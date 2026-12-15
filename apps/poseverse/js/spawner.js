// ???????? / ?????? 3D ????????
import { WORLD, STAR_ACTIONS, STAR_WORLD_POS } from './config.js';
import { getRacingBodySpawnKind } from './racing-body-difficulty.js';

const R = WORLD.reach;
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

function reachPos(side) {
  let x, y;
  if (side === 'left') { x = rand(R.xMin, -0.2); y = rand(1.4, R.yMax); }
  else if (side === 'right') { x = rand(0.2, R.xMax); y = rand(1.4, R.yMax); }
  else if (side === 'up') { x = rand(-0.4, 0.4); y = rand(1.75, R.yMax); }
  else { x = rand(R.xMin, R.xMax); y = rand(R.yMin, R.yMax); }
  const z = rand(R.zMin, R.zMax);
  return { x, y, z };
}

export class Spawner {
  constructor(game) {
    this.game = game;
    this.timers = {};
    this.phase = null;
    this.fantasyRoute = null;
  }

  setPhase(key) {
    this.phase = key;
    this.timers = { cloud: 0.3, bubble: 1.5, dark: 0.8, chime: 0.6, starGap: 0.6, fantasy: 0.55, ninja: 0.55, city: 0.5 };
    this.fantasyRoute = null;
  }

  get diff() { return this.game.diff; }
  get scene() { return this.game.scene; }
  get ox() { return (this.scene.avatar && this.scene.avatar.visible) ? this.scene.avatar.position.x : 0; }

  update(dt) {
    if (this.game.modeTheme === 'city') return this._city(dt);
    // 镜像湖模式：关卡逻辑由 MirrorLakeDirector 控制，spawner 不生成旧奇幻目标
    if (this.game.modeTheme === 'fantasy') return;
    if (this.game.modeTheme === 'ninja') return this._ninja(dt);
    switch (this.phase) {
      case 'warmup': this._warmup(dt); break;
      case 'stretch': this._stretch(dt); break;
      case 'dodge': this._dodge(dt); break;
      case 'relax': this._relax(dt); break;
    }
  }

  _ninja(dt) {
    this.timers.ninja -= dt;
    if (this.timers.ninja > 0) return;
    const stage = Math.floor((this.game.elapsed / this.game.totalSeconds) * 3);
    const lane = Math.random() > 0.5 ? 1 : -1;
    if (stage === 0) {
      this.scene.spawnNinjaTarget({ type: 'attack', action: 'handsUp', x: lane * 0.9, y: 1.6, z: -2.2, prompt: '????', side: lane < 0 ? 'left' : 'right' });
      if (Math.random() > 0.5) this.scene.spawnNinjaTarget({ type: 'shuriken', action: 'armsOpen', x: -lane * 1.2, y: 1.25, z: -2.4, prompt: '????' });
    } else if (stage === 1) {
      this.scene.spawnNinjaTarget({ type: 'attack', action: lane > 0 ? 'reachRight' : 'reachLeft', x: lane * 1.2, y: 1.55, z: -2.2, prompt: '????', side: lane < 0 ? 'left' : 'right' });
      if (Math.random() > 0.4) this.scene.spawnNinjaTarget({ type: 'slash', action: 'armsOpen', x: 0, y: 1.55, z: -2.3, prompt: '??????' });
    } else {
      this.scene.spawnNinjaTarget({ type: 'shuriken', action: Math.random() > 0.5 ? 'reachLeft' : 'reachRight', x: 0, y: 1.75, z: -2.6, prompt: '???????' });
      if (Math.random() > 0.5) this.scene.spawnNinjaTarget({ type: 'attack', action: 'handsUp', x: 0, y: 1.9, z: -2.1, prompt: '????' });
    }
    this.timers.ninja = 0.8;
  }

  _fantasy(dt) {
    this.timers.fantasy -= dt;
    if (this.timers.fantasy > 0) return;

    if (!this.fantasyRoute) this.fantasyRoute = { progress: 0, finishSpawned: false };
    this.fantasyRoute.progress += 1;
    const segment = Math.min(2, Math.floor((this.game.elapsed / this.game.totalSeconds) * 3));
    const slot = Math.random();

    if (segment === 0) {
      this._spawnFantasy({ type: 'magic', action: 'handsUp', x: 0, y: 1.75, z: -2.0, prompt: '??????????' });
      this._spawnFantasy({ type: 'crystal', action: 'armsOpen', x: slot > 0.5 ? -1.45 : 1.45, y: 1.42 + Math.random() * 0.2, z: -2.2, prompt: '??????????' });
      if (this.fantasyRoute.progress % 2 === 0) {
        this._spawnFantasy({ type: 'sigil', action: 'armsOpen', x: 0, y: 1.58, z: -2.45, prompt: '??????????' });
      }
    } else if (segment === 1) {
      this._spawnFantasy({ type: 'crystal', action: slot > 0.5 ? 'reachLeft' : 'reachRight', x: slot > 0.5 ? -1.7 : 1.7, y: 1.5 + Math.random() * 0.28, z: -2.3, prompt: '??????????' });
      this._spawnFantasy({ type: 'sigil', action: 'armsOpen', x: 0, y: 1.62, z: -2.6, prompt: '??????????' });
      if (this.fantasyRoute.progress % 3 === 0) {
        this._spawnFantasy({ type: 'magic', action: 'handsUp', x: 0, y: 1.9, z: -2.1, prompt: '????????' });
      }
    } else {
      this._spawnFantasy({ type: 'sigil', action: slot > 0.5 ? 'reachLeft' : 'reachRight', x: 0, y: 1.74, z: -2.35, prompt: '????????????' });
      this._spawnFantasy({ type: 'magic', action: 'handsUp', x: 0, y: 1.96, z: -2.05, prompt: '??????????' });
      if (!this.fantasyRoute.finishSpawned && this.fantasyRoute.progress > 8) {
        this._spawnFantasy({ type: 'finishGate', action: 'armsOpen', x: 0, y: 1.35, z: -3.2, prompt: '?????' });
        this.fantasyRoute.finishSpawned = true;
      }
    }

    this.timers.fantasy = segment === 2 ? 0.75 : 0.9;
  }

  _spawnFantasy(spec) {
    const p = { type: spec.type, action: spec.action, prompt: spec.prompt, x: spec.x, y: spec.y, z: spec.z };
    this.game.scene.spawnFantasyTarget(p);
  }

  _city(dt) {
    this.timers.city -= dt;
    if (this.timers.city <= 0) {
      if (this.game.racingSceneMode === 'basic') {
        this._spawnBasicRacingPattern();
        this.timers.city = 1.55 / (this.diff.spawnMul || 1);
        return;
      }
      const lane = Math.floor(Math.random() * 3) - 1;
      const roll = Math.random();
      const kind = this.game.bodyDifficulty
        ? getRacingBodySpawnKind(this.game.bodyDifficulty.level, roll)
        : roll < 0.5 ? 'coin' : roll < 0.72 ? 'boost' : 'obstacle';
      this.scene.spawnCityTarget({ type: kind, lane, z: -12 - Math.random() * 6, speed: 1.4 + Math.random() * 1.5 });
      const adaptiveSpawnScale = this.game.bodyDifficulty?.profile?.spawnScale || 1;
      this.timers.city = 1.35 / ((this.diff?.spawnMul || 1) * adaptiveSpawnScale);
    }
  }

  _spawnBasicRacingPattern() {
    const patternIndex = (this.basicPatternIndex || 0) % 3;
    this.basicPatternIndex = patternIndex + 1;
    const coinLane = patternIndex - 1;
    const obstacleLane = ((patternIndex + 1) % 3) - 1;
    const coinZ = [-10.5, -12.8, -15.1];
    coinZ.forEach((z, index) => {
      this.scene.spawnCityTarget({ type: 'coin', lane: coinLane, z, speed: 1.25 });
      if (index === 1) {
        this.scene.spawnCityTarget({
          type: 'obstacle', kind: 'barrier', lane: obstacleLane, z: z - 0.35, speed: 1.25,
        });
      }
    });
  }

  _warmup(dt) {
    this.timers.cloud -= dt;
    this.timers.bubble -= dt;
    if (this.timers.cloud <= 0 && this.scene.count('cloud') < 4) {
      this._spawnCloud(pick(['left', 'right', 'up', null]));
      this.timers.cloud = rand(1.0, 1.7) / this.diff.spawnMul;
    }
    if (this.timers.bubble <= 0) {
      this._spawnBubble();
      this.timers.bubble = rand(2.6, 4.2) / this.diff.spawnMul;
    }
  }

  _stretch(dt) {
    this.timers.starGap -= dt;
    const hasStar = this.scene.targets.some((t) => t.type === 'star' && !t.lit);
    if (!hasStar && this.timers.starGap <= 0) {
      this._spawnStar();
      this.timers.starGap = rand(0.7, 1.2);
    }
    this.timers.cloud -= dt;
    if (this.timers.cloud <= 0 && this.scene.count('cloud') < 2) {
      this._spawnCloud(null, 0.6);
      this.timers.cloud = rand(2.6, 4) / this.diff.spawnMul;
    }
  }

  _dodge(dt) {
    this.timers.dark -= dt;
    this.timers.cloud -= dt;
    if (this.timers.dark <= 0 && this.scene.count('dark') < 4) {
      this._spawnDark();
      this.timers.dark = rand(1.3, 2.1) / this.diff.dodgeMul;
    }
    if (this.timers.cloud <= 0 && this.scene.count('cloud') < 2) {
      this._spawnCloud(pick(['left', 'right']), 0.8);
      this.timers.cloud = rand(2.2, 3.4) / this.diff.spawnMul;
    }
  }

  _relax(dt) {
    this.timers.chime -= dt;
    this.timers.bubble -= dt;
    if (this.timers.chime <= 0 && this.scene.count('chime') < 2) {
      this._spawnChime();
      this.timers.chime = rand(2.6, 3.8) / this.diff.chimeBias;
    }
    if (this.timers.bubble <= 0) {
      this._spawnBubble(0.8);
      this.timers.bubble = rand(3, 5);
    }
  }

  _spawnCloud(side = null, speedScale = 1) {
    const pos = reachPos(side);
    pos.x += this.ox;
    const drift = (Math.random() * 2 - 1) * 0.05 * this.diff.speedMul * speedScale;
    this.scene.spawnTarget({ type: 'cloud', pos, vel: { x: drift, y: 0, z: 0 }, life: 8 });
  }

  _spawnBubble(speedScale = 1) {
    const pos = reachPos(null);
    pos.y = rand(R.yMin, R.yMax);
    pos.x += this.ox;
    const drift = (Math.random() * 2 - 1) * 0.08 * this.diff.speedMul * speedScale;
    this.scene.spawnTarget({ type: 'bubble', pos, vel: { x: drift, y: 0.03, z: 0 }, life: 6 });
  }

  _spawnStar() {
    const action = this._weightedStarAction();
    const def = STAR_ACTIONS.find((a) => a.action === action);
    const p = STAR_WORLD_POS[action] || STAR_WORLD_POS.handsUp;
    const pos = { x: p.x + this.ox, y: p.y, z: p.z };
    this.scene.spawnTarget({ type: 'star', action, prompt: def.prompt, pos, life: 12 });
  }

  _weightedStarAction() {
    const w = this.diff.starWeights || { handsUp: 2, armsOpen: 2, reachLeft: 2, reachRight: 2 };
    const bag = [];
    for (const k of Object.keys(w)) for (let i = 0; i < w[k]; i++) bag.push(k);
    return pick(bag.length ? bag : ['handsUp']);
  }

  _spawnDark() {
    const speed = rand(0.5, 0.9) * this.diff.speedMul * this.diff.dodgeMul;
    if (Math.random() < 0.65) {
      const side = Math.random() < 0.5 ? -1 : 1;
      const pos = { x: side * 1.25, y: rand(1.3, 1.7), z: rand(0.05, 0.3) };
      this.scene.spawnTarget({ type: 'dark', pos, vel: { x: -side * speed, y: 0, z: 0 }, life: 6 });
    } else {
      const pos = { x: rand(-0.4, 0.4), y: 2.6, z: rand(0.05, 0.3) };
      this.scene.spawnTarget({ type: 'dark', pos, vel: { x: 0, y: -speed * 0.9, z: 0 }, life: 6 });
    }
  }

  _spawnChime() {
    const pos = reachPos(pick(['left', 'right', 'up', null]));
    pos.x += this.ox;
    this.scene.spawnTarget({ type: 'chime', pos, vel: { x: 0, y: 0, z: 0 }, life: 11 });
  }
}
