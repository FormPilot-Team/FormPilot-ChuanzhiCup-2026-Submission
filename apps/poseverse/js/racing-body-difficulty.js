export const BODY_DIFFICULTY_LEVELS = Object.freeze({
  simple: 'simple',
  hard: 'hard',
  superHard: 'super-hard',
});

const CORE_ACTIONS = Object.freeze([
  '轻轻侧倾选择目标线路',
  '自动巡航，踏步可额外提速',
  '双手上举触发冲刺',
]);

export const BODY_DIFFICULTY_PROFILES = Object.freeze({
  [BODY_DIFFICULTY_LEVELS.simple]: Object.freeze({
    level: BODY_DIFFICULTY_LEVELS.simple,
    label: '简单',
    color: '#7fffd4',
    paceScale: 0.96,
    spawnScale: 0.78,
    obstacleChance: 0.04,
    steeringAssistScale: 1.04,
    edgeSpeedRetain: 0.9,
    baseControlsAlwaysEnabled: true,
    coreActions: CORE_ACTIONS,
    bonusActions: Object.freeze([]),
    prompt: '轻轻侧倾选线 · 自动巡航 · 双手上举冲刺',
  }),
  [BODY_DIFFICULTY_LEVELS.hard]: Object.freeze({
    level: BODY_DIFFICULTY_LEVELS.hard,
    label: '困难',
    color: '#ffd866',
    paceScale: 0.99,
    spawnScale: 0.88,
    obstacleChance: 0.07,
    steeringAssistScale: 0.98,
    edgeSpeedRetain: 0.85,
    baseControlsAlwaysEnabled: true,
    coreActions: CORE_ACTIONS,
    bonusActions: Object.freeze(['稳定踏步 1.2 秒触发节奏增压']),
    prompt: '保持稳定踏步 1.2 秒，可触发节奏增压',
  }),
  [BODY_DIFFICULTY_LEVELS.superHard]: Object.freeze({
    level: BODY_DIFFICULTY_LEVELS.superHard,
    label: '超级困难',
    color: '#ff7de9',
    paceScale: 1.02,
    spawnScale: 0.98,
    obstacleChance: 0.1,
    steeringAssistScale: 0.96,
    edgeSpeedRetain: 0.84,
    baseControlsAlwaysEnabled: true,
    coreActions: CORE_ACTIONS,
    bonusActions: Object.freeze([
      '稳定踏步 1.2 秒触发节奏增压',
      '踏步中反向侧倾后上举，完成三段连携',
    ]),
    prompt: '三段连携：踏步中左倾 → 右倾 → 双手上举',
  }),
});

const LEVEL_ORDER = Object.freeze([
  BODY_DIFFICULTY_LEVELS.simple,
  BODY_DIFFICULTY_LEVELS.hard,
  BODY_DIFFICULTY_LEVELS.superHard,
]);

const clamp01 = (value) => Math.max(0, Math.min(1, Number(value) || 0));
const levelRank = (level) => Math.max(0, LEVEL_ORDER.indexOf(level));
const validLevel = (level, fallback = BODY_DIFFICULTY_LEVELS.simple) => (
  LEVEL_ORDER.includes(level) ? level : fallback
);

export function sanitizeBodyDifficultyPolicy(policy = {}) {
  const safetyLimited = policy.cautious === true || policy.lowerRisk === true;
  const requestedMaximum = validLevel(policy.maxLevel, BODY_DIFFICULTY_LEVELS.superHard);
  const maxLevel = safetyLimited ? BODY_DIFFICULTY_LEVELS.simple : requestedMaximum;
  const requestedInitial = validLevel(policy.initialLevel, BODY_DIFFICULTY_LEVELS.simple);
  const initialLevel = LEVEL_ORDER[Math.min(levelRank(requestedInitial), levelRank(maxLevel))];
  return {
    cautious: policy.cautious === true,
    lowerRisk: policy.lowerRisk === true,
    maxLevel,
    initialLevel,
  };
}

export function getRacingBodySpawnKind(level, randomValue = Math.random()) {
  const profile = BODY_DIFFICULTY_PROFILES[validLevel(level)]
    || BODY_DIFFICULTY_PROFILES[BODY_DIFFICULTY_LEVELS.simple];
  const roll = clamp01(randomValue);
  const obstacleStart = 1 - profile.obstacleChance;
  if (roll >= obstacleStart) return 'obstacle';
  if (roll >= obstacleStart - 0.24) return 'boost';
  return 'coin';
}

export function applyRacingBodyActionReward(city, scoreboard, event) {
  if (!city || !event || !['rhythm-charge', 'precision-chain'].includes(event.type)) return false;
  city.energy = Math.min(100, Math.max(0, Number(city.energy) || 0) + Math.max(0, Number(event.energy) || 0));
  city.boost = Math.min(1, Math.max(0, Number(city.boost) || 0) + Math.max(0, Number(event.boost) || 0));
  city.combo = Math.max(0, Math.trunc(Number(city.combo) || 0)) + 1;
  if (scoreboard) scoreboard.score = Math.max(0, Number(scoreboard.score) || 0) + Math.max(0, Number(event.score) || 0);
  return true;
}

function qualityScore(quality, key, fallback = 0) {
  const metric = quality?.[key];
  return metric?.status === 'ok' && Number.isFinite(metric.score)
    ? clamp01(metric.score) : clamp01(fallback);
}

function capabilitySnapshot(controls = {}) {
  const quality = controls.quality || {};
  const confidence = clamp01(controls.confidence);
  return {
    tracking: controls.tracking === true && controls.steeringAvailable === true,
    fullActions: controls.steppingAvailable === true
      && controls.boostAvailable === true
      && controls.lowerBodyReady === true
      && controls.upperBodyReady === true,
    confidence,
    trackingQuality: qualityScore(quality, 'trackingQuality', confidence),
    steeringStability: qualityScore(quality, 'steeringStability', 0),
    movementAmplitude: qualityScore(quality, 'movementAmplitude', 0),
    rhythm: qualityScore(quality, 'rhythmConsistency', 0),
    balance: qualityScore(quality, 'leftRightBalance', 0),
  };
}

export class RacingBodyDifficultyAI {
  constructor(policy = {}) {
    this.policy = sanitizeBodyDifficultyPolicy(policy);
    this.reset(0);
  }

  reset(nowMs = 0) {
    this.level = this.policy.initialLevel;
    this.candidateLevel = null;
    this.candidateSince = null;
    this.lastChangeAt = Number(nowMs) || 0;
    this.lastCollisions = 0;
    this.upgradeBlockedUntil = 0;
    this.changeReason = this.policy.maxLevel === BODY_DIFFICULTY_LEVELS.simple
      ? '身体安全策略保持简单档' : 'AI 正在观察身体状态';
    this.cadenceSince = null;
    this.lastCadenceRewardAt = -Infinity;
    this.comboStage = 0;
    this.comboDirection = 0;
    this.comboExpiresAt = 0;
    this.lastBoostEventId = null;
    this.bonusCount = 0;
    this.lastNow = Math.max(0, Number(nowMs) || 0);
    return this.snapshot();
  }

  update({ controls = {}, nowMs = 0, collisions = 0 } = {}) {
    const now = Math.max(0, Number(nowMs) || 0);
    this.lastNow = now;
    const collisionCount = Math.max(0, Math.trunc(Number(collisions) || 0));
    const capability = capabilitySnapshot(controls);
    let changed = false;
    let reason = this.changeReason;

    if (levelRank(this.level) > levelRank(this.policy.maxLevel)) {
      changed = this._setLevel(this.policy.maxLevel, now);
      reason = '身体安全策略限制当前难度';
    } else if (!capability.tracking) {
      changed = this._setLevel(BODY_DIFFICULTY_LEVELS.simple, now);
      reason = '追踪不稳定，AI 已回到简单档';
      this.upgradeBlockedUntil = Math.max(this.upgradeBlockedUntil, now + 8000);
    } else if (collisionCount > this.lastCollisions) {
      const nextRank = Math.max(0, levelRank(this.level) - 1);
      changed = this._setLevel(LEVEL_ORDER[nextRank], now);
      reason = '检测到碰撞，AI 已降低一档';
      this.upgradeBlockedUntil = Math.max(this.upgradeBlockedUntil, now + 12000);
    } else if (capability.trackingQuality < 0.55 || capability.confidence < 0.5) {
      changed = this._setLevel(BODY_DIFFICULTY_LEVELS.simple, now);
      reason = '身体识别质量下降，AI 已回到简单档';
      this.upgradeBlockedUntil = Math.max(this.upgradeBlockedUntil, now + 8000);
    } else if (
      this.level === BODY_DIFFICULTY_LEVELS.superHard
      && (capability.trackingQuality < 0.75 || capability.steeringStability < 0.65)
    ) {
      changed = this._setLevel(BODY_DIFFICULTY_LEVELS.hard, now);
      reason = '动作稳定性下降，AI 已降低一档';
      this.upgradeBlockedUntil = Math.max(this.upgradeBlockedUntil, now + 10000);
    } else if (
      this.level === BODY_DIFFICULTY_LEVELS.hard
      && (!capability.fullActions || capability.steeringStability < 0.52)
    ) {
      changed = this._setLevel(BODY_DIFFICULTY_LEVELS.simple, now);
      reason = '当前动作能力更适合简单档';
      this.upgradeBlockedUntil = Math.max(this.upgradeBlockedUntil, now + 8000);
    } else if (now >= this.upgradeBlockedUntil) {
      const upgrade = this._evaluateUpgrade(capability, now);
      changed = upgrade.changed;
      if (upgrade.reason) reason = upgrade.reason;
    } else {
      this._clearCandidate();
    }

    this.lastCollisions = collisionCount;
    if (changed) {
      this.changeReason = reason;
      this._resetActionSequence();
    }
    const actionEvent = this._updateActions(controls, now);
    return this.snapshot({
      changed,
      reason,
      actionEvent,
      capability,
      actionWindowActive: controls.safeActionWindow === true,
    });
  }

  _evaluateUpgrade(capability, now) {
    const maximumRank = levelRank(this.policy.maxLevel);
    const currentRank = levelRank(this.level);
    if (currentRank >= maximumRank || !capability.fullActions) {
      this._clearCandidate();
      return { changed: false, reason: null };
    }

    if (this.level === BODY_DIFFICULTY_LEVELS.simple) {
      const eligible = capability.trackingQuality >= 0.76
        && capability.steeringStability >= 0.68
        && capability.movementAmplitude >= 0.18;
      return this._holdUpgrade(eligible, BODY_DIFFICULTY_LEVELS.hard, now, 8000,
        '身体状态稳定，AI 已切换到困难档');
    }

    const eligible = capability.trackingQuality >= 0.86
      && capability.steeringStability >= 0.8
      && capability.rhythm >= 0.72
      && capability.balance >= 0.7
      && capability.confidence >= 0.78;
    return this._holdUpgrade(eligible, BODY_DIFFICULTY_LEVELS.superHard, now, 14000,
      '节奏与左右协调持续稳定，AI 已切换到超级困难');
  }

  _holdUpgrade(eligible, targetLevel, now, holdMs, reason) {
    if (!eligible) {
      this._clearCandidate();
      return { changed: false, reason: null };
    }
    if (this.candidateLevel !== targetLevel || this.candidateSince == null) {
      this.candidateLevel = targetLevel;
      this.candidateSince = now;
      return { changed: false, reason: null };
    }
    if (now - this.candidateSince < holdMs) return { changed: false, reason: null };
    const changed = this._setLevel(targetLevel, now);
    return { changed, reason: changed ? reason : null };
  }

  _setLevel(level, now) {
    const safeLevel = LEVEL_ORDER[Math.min(levelRank(validLevel(level)), levelRank(this.policy.maxLevel))];
    this._clearCandidate();
    if (safeLevel === this.level) return false;
    this.level = safeLevel;
    this.lastChangeAt = now;
    return true;
  }

  _clearCandidate() {
    this.candidateLevel = null;
    this.candidateSince = null;
  }

  _updateActions(controls, now) {
    if (this.lastBoostEventId == null) {
      this.lastBoostEventId = Math.max(0, Math.trunc(Number(controls.boostEventId) || 0));
    }
    let actionEvent = null;
    // Bonus combinations are offered only on a clear straight. Steering and
    // the core controls remain available everywhere and are never replaced.
    if (controls.safeActionWindow !== true) {
      this.cadenceSince = null;
      this._resetPrecisionChainIfExpired(Number.POSITIVE_INFINITY);
      return null;
    }
    if (this.level === BODY_DIFFICULTY_LEVELS.superHard) {
      actionEvent = this._updatePrecisionChain(controls, now);
    } else {
      this._resetPrecisionChainIfExpired(now);
    }
    if (!actionEvent && levelRank(this.level) >= levelRank(BODY_DIFFICULTY_LEVELS.hard)) {
      actionEvent = this._updateCadence(controls, now);
    } else if (levelRank(this.level) < levelRank(BODY_DIFFICULTY_LEVELS.hard)) {
      this.cadenceSince = null;
    }
    this.lastBoostEventId = Math.max(
      this.lastBoostEventId,
      Math.max(0, Math.trunc(Number(controls.boostEventId) || 0)),
    );
    if (actionEvent) this.bonusCount += 1;
    return actionEvent;
  }

  _updateCadence(controls, now) {
    const cadenceActive = controls.tracking === true
      && controls.steppingAvailable === true
      && Number(controls.stepRate) >= 2.15
      && Math.abs(Number(controls.steer) || 0) <= 0.72;
    if (!cadenceActive) {
      this.cadenceSince = null;
      return null;
    }
    if (this.cadenceSince == null) this.cadenceSince = now;
    if (now - this.cadenceSince < 1200 || now - this.lastCadenceRewardAt < 4500) return null;
    this.cadenceSince = now;
    this.lastCadenceRewardAt = now;
    return { type: 'rhythm-charge', label: '节奏增压', energy: 6, boost: 0.08, score: 30 };
  }

  _updatePrecisionChain(controls, now) {
    this._resetPrecisionChainIfExpired(now);
    const stepping = controls.tracking === true
      && controls.steppingAvailable === true
      && Number(controls.stepRate) >= 1.55;
    const direction = Math.abs(Number(controls.steer) || 0) >= 0.48
      ? Math.sign(Number(controls.steer)) : 0;
    const boostEventId = Math.max(0, Math.trunc(Number(controls.boostEventId) || 0));

    if (this.comboStage === 0 && stepping && direction) {
      this.comboStage = 1;
      this.comboDirection = direction;
      this.comboExpiresAt = now + 3200;
    } else if (this.comboStage === 1 && stepping && direction === -this.comboDirection) {
      this.comboStage = 2;
      this.comboExpiresAt = now + 2800;
    } else if (this.comboStage === 2 && boostEventId > this.lastBoostEventId) {
      this.comboStage = 0;
      this.comboDirection = 0;
      this.comboExpiresAt = 0;
      return { type: 'precision-chain', label: '三段连携', energy: 14, boost: 0.18, score: 90 };
    }
    return null;
  }

  _resetPrecisionChainIfExpired(now) {
    if (this.comboStage > 0 && now > this.comboExpiresAt) {
      this.comboStage = 0;
      this.comboDirection = 0;
      this.comboExpiresAt = 0;
    }
  }

  _resetActionSequence() {
    this.cadenceSince = null;
    this.comboStage = 0;
    this.comboDirection = 0;
    this.comboExpiresAt = 0;
  }

  snapshot(extra = {}) {
    const profile = BODY_DIFFICULTY_PROFILES[this.level];
    const candidateHoldMs = this.candidateLevel === BODY_DIFFICULTY_LEVELS.superHard ? 14000 : 8000;
    const candidateProgress = this.candidateSince == null ? 0
      : clamp01((this.lastNow - this.candidateSince) / candidateHoldMs);
    const actionProgress = this.level === BODY_DIFFICULTY_LEVELS.superHard
      ? this.comboStage / 3
      : this.cadenceSince == null ? 0 : clamp01((this.lastNow - this.cadenceSince) / 1200);
    const prompt = this.level !== BODY_DIFFICULTY_LEVELS.superHard
      ? profile.prompt
      : this.comboStage === 0
        ? '三段连携 1/3：踏步中向任一侧倾斜'
        : this.comboStage === 1
          ? '三段连携 2/3：保持踏步并向另一侧倾斜'
          : '三段连携 3/3：双手上举完成连携';
    return {
      level: this.level,
      label: profile.label,
      profile,
      prompt,
      actionProgress,
      candidateLevel: this.candidateLevel,
      candidateProgress,
      changeReason: this.changeReason,
      bonusCount: this.bonusCount,
      changed: extra.changed === true,
      reason: extra.reason || this.changeReason,
      actionEvent: extra.actionEvent || null,
      actionWindowActive: extra.actionWindowActive === true,
      capability: extra.capability || null,
    };
  }
}
