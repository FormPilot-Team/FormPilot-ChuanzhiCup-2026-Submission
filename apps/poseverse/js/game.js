// 游戏主循环 + 四阶段状态机 + 3D 碰撞 + 3D 场景驱动 + 2D HUD 叠加
import { RACING_GAMEPLAY, RENDER, PHASES, HOLD_MS, HAND_HIT } from './config.js';
import { ActionDetector, stabilityFromSpeed, relaxFromSpeed } from './actions.js';
import { ScoreBoard } from './scoring.js';
import { Spawner } from './spawner.js';
import { Scene3D } from './scene3d.js';
import { Particle, FloatText } from './entities.js';
import { PoseInputAdapter } from './pose-input-adapter.js';
import { applyRacingControls } from './racing-input-controller.js';
import { GamePauseState, neutralizePausedRacingInput, requestGamePause } from './game-pause-state.js';
import { MirrorLakeDetector } from './mirror-lake-actions.js';
import { TempleRunnerController } from './temple-runner-logic.js';
import { FantasyRunnerPoseInput } from './fantasy-runner-pose-input.js';
import { getFantasyRunnerKeyboardInput } from './fantasy-runner-input.js';
import { RACING_TRACK_LENGTH } from './racing-track-path.js';
import {
  RACING_DRIVABLE_HALF_WIDTH,
  advanceRacingVehicleDynamics,
  detectSweptRacingCollision,
  getRacingCurveSeverity,
  getRacingControlProfile,
  getRacingRelativeDistance,
} from './racing-world-motion.js';
import { RacingWeatherSystem } from './racing-weather-system.js';
import {
  createRacingCompetition,
  getCompetitionSnapshot,
  updateRacingCompetition,
} from './racing-competition.js';
import {
  RacingBodyDifficultyAI,
  applyRacingBodyActionReward,
} from './racing-body-difficulty.js';
import {
  advanceRacingPowertrain,
  applyRacingPowertrainImpact,
  createRacingPowertrainState,
} from './racing-powertrain.js';
import { advanceRacingStartSequence, createRacingStartSequence } from './racing-start-sequence.js';
import { createRacingMiniMapLayout, projectRacingMiniMapDistance } from './racing-mini-map.js';
import { PredictiveSharedController } from './racing-shared-control.js';
import { advanceTrackingLossSafety, resolveTrackingSafetyMode } from './tracking-safety-policy.js';
import { getRacingSceneProfile, normalizeRacingSceneMode } from './racing-scene-mode.js';
import {
  BASIC_RACING_LANE_CENTERS,
  advanceBasicLaneVehicle,
  getBasicLaneFromPalmPosition,
  updateKeyboardLaneTarget,
  updateBasicLaneCommand,
} from './racing-basic-lane-control.js';

const { W, H } = RENDER;
const BODY_R = 0.18; // 身体被乌云命中的半径（米）

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export class Game {
  constructor({ sceneCanvas, hudCanvas, pose, poseInput = null, audio, video }) {
    this.scene = new Scene3D(sceneCanvas);
    this.hud = hudCanvas;
    this.ctx = hudCanvas.getContext('2d');
    this.hudPixelRatio = Math.min(globalThis.devicePixelRatio || 1, 2);
    hudCanvas.width = Math.round(W * this.hudPixelRatio);
    hudCanvas.height = Math.round(H * this.hudPixelRatio);
    this.ctx.setTransform(this.hudPixelRatio, 0, 0, this.hudPixelRatio, 0, 0);
    this.hudArt = this._loadHudArt();
    this.pose = pose;
    this.poseInput = poseInput || new PoseInputAdapter(pose);
    this.audio = audio;
    this.video = video;
    this.spawner = new Spawner(this);
    this.onFinish = null;
    this.onPauseChange = null;
    this.onAgentSnapshot = null;
    this.onControlSnapshot = null;
    this.onSafetyEvent = null;
    this._lastAgentSnapshotAt = 0;
    this._lastControlSnapshotAt = 0;
    this._trackingLostSince = null;
    this._lastAdaptiveFailureCount = 0;
    this.running = false;
    this.paused = false;
    this.pauseState = new GamePauseState();
    this._loopGeneration = 0;
    // 持续渲染场景（即使在菜单也显示 3D 背景）
    this._idleRender();
  }

  _idleRender() {
    const tick = () => {
      if (!this.running) {
        // 菜单时也让关键点驱动角色（若已就绪）
        const world = this.pose && this.pose.ready ? this.pose.getWorld() : null;
        const image = this.pose && this.pose.ready ? this.pose.getImage() : null;
        this.scene.updateAvatar(world, image, { x: 0, y: 0 }, 1 / 60);
        this.scene.updateTargets(1 / 60);
        this.scene.render();
        requestAnimationFrame(tick);
      }
    };
    requestAnimationFrame(tick);
  }

  start({
    status,
    mode,
    durationSec = null,
    controlMode = 'upper-body',
    weather = 'dynamic',
    bodyDifficultyPolicy = null,
    racingSceneMode = 'basic',
  }) {
    this.diff = { ...status };
    this.mode = mode;
    this.controlMode = controlMode;
    this.weatherMode = weather;
    this.bodyDifficultyPolicy = bodyDifficultyPolicy || {};
    this.racingSceneMode = normalizeRacingSceneMode(racingSceneMode);
    this.racingSceneProfile = getRacingSceneProfile(this.racingSceneMode);
    this.scene.setRacingSceneMode?.(this.racingSceneMode);
    this.totalSeconds = Number.isFinite(durationSec) ? Math.min(mode.seconds, durationSec) : mode.seconds;
    this._trackingLostSince = null;
    this._lastControlSnapshotAt = 0;
    this._lastAdaptiveFailureCount = 0;

    const totalWeight = PHASES.reduce((s, p) => s + p.weight, 0);
    let acc = 0;
    this.phaseDurations = PHASES.map((p) => {
      const d = Math.round((this.totalSeconds * p.weight) / totalWeight);
      acc += d;
      return d;
    });
    this.phaseDurations[PHASES.length - 1] += this.totalSeconds - acc;

    this.scene.reset();
    this.particles = [];
    this.floats = [];
    this.modeTheme = mode.theme || 'fantasy';
    this._applyTheme(this.modeTheme);
    this.popups = [];
    this.gauge = 0.6;
    this.scoreboard = new ScoreBoard();
    this.detector = new ActionDetector();

    this.elapsed = 0;
    this.phaseIndex = 0;
    this.phaseElapsed = 0;
    this.damageFlash = 0;
    this.damageShake = 0;
    this.phaseBanner = { text: '', sub: '', time: 0 };
    this._lastWholeSecond = -1;

    const initialRacingControls = this.modeTheme === 'city' ? this.poseInput.getSnapshot() : null;
    this.racingWeather = this.modeTheme === 'city' ? new RacingWeatherSystem({ mode: weather }) : null;
    this.weatherState = this.racingWeather?.snapshot?.() || null;
    this.racingCompetition = this.modeTheme === 'city' && this.racingSceneProfile.competition
      ? createRacingCompetition() : null;
    this.raceStartSequence = this.modeTheme === 'city' ? createRacingStartSequence() : null;
    this.racingMiniMap = this.modeTheme === 'city'
      ? (this.racingMiniMap || createRacingMiniMapLayout()) : this.racingMiniMap;
    const initialCompetition = this.racingCompetition
      ? getCompetitionSnapshot(this.racingCompetition)
      : { position: 1, totalCars: 1, rivals: [] };
    this.city = {
      lane: 1, steer: 0, intentSteer: 0, speed: 0, boost: 0, distance: 0, energy: 0, combo: 0,
      lateralOffset: 0, targetLateralOffset: 0, lateralVelocity: 0, steeringAngle: 0, recentering: false,
      vehicleHeading: null, headingError: 0, yawRate: 0, slipAngle: 0,
      forwardPace: 0, longitudinalAcceleration: 0,
      steeringAssist: 0, assistedSteer: 0, curveSeverity: 0, assistedControl: false,
      trackDistance: 0, previousTrackDistance: 0, previousLateralOffset: 0,
      basicTargetLane: 1, basicLaneInputDirection: 0,
      keyboardTargetLane: 1, lastKeyboardSteerEventId: initialRacingControls?.steerEventId ?? 0,
      lap: 0, lapProgress: 0,
      laneSwitches: 0, collisions: 0, avgSpeed: 0, highestSpeed: 0, collectedEnergy: 0,
      shake: 0, lastLaneSwitch: 0, kneeMotion: 0, stepCount: 0,
      lastBoostEventId: initialRacingControls?.boostEventId ?? 0,
      lastResetEventId: initialRacingControls?.resetEventId ?? 0,
      lastRivalCollisionAt: -10,
      collisionGhostUntil: 0,
      lastEdgeCollisionAt: -10,
      position: initialCompetition.position,
      totalCars: initialCompetition.totalCars,
      rivals: initialCompetition.rivals,
      bodyActionBonuses: 0,
      powertrain: createRacingPowertrainState(),
    };
    this.bodyDifficultyAI = this.modeTheme === 'city'
      && !['keyboard', 'gesture'].includes(this.controlMode)
      ? new RacingBodyDifficultyAI(this.bodyDifficultyPolicy)
      : null;
    this.bodyDifficulty = this.bodyDifficultyAI?.snapshot?.() || null;
    this.racingSharedController = this.modeTheme === 'city' && this.controlMode !== 'keyboard'
      && this.racingSceneProfile.competition
      ? new PredictiveSharedController()
      : null;
    // 镜像湖系统初始化（仅奇幻章节使用）
    if (this.modeTheme === 'fantasy') {
      this._mlDetector = new MirrorLakeDetector();
      this._mlDirector = null;
      this.runner = new TempleRunnerController();
      const initialKeyboard = this.controlMode === 'keyboard'
        ? getFantasyRunnerKeyboardInput(this.poseInput.getSnapshot?.() || {})
        : { jumpEventId: 0, resetEventId: 0 };
      this._runnerKeyboardEvents = {
        jumpEventId: initialKeyboard.jumpEventId,
        resetEventId: initialKeyboard.resetEventId,
      };
      const initialRunnerControls = this.controlMode === 'keyboard'
        ? null : (this.poseInput.getSnapshot?.() || {});
      this._runnerPoseInput = this.controlMode === 'keyboard' ? null : new FantasyRunnerPoseInput({
        controlMode: this.controlMode,
        initialHandsRaised: initialRunnerControls?.handsRaised === true,
      });
      this._runnerHint = this.controlMode === 'keyboard'
        ? 'A/D 换道 · W/Space 跳跃 · S 滑行'
        : this.controlMode === 'upper-body'
          ? '双臂胸前交叉成 X 滑行'
          : '守卫已苏醒';
      this._runnerHintTimer = ['keyboard', 'upper-body'].includes(this.controlMode) ? 5.5 : 2.4;
      this.scene.mirrorLake?.reset?.();
      this.scene.setFantasyRunnerState?.(this.runner.snapshot());
    } else {
      this._mlDetector = null;
      this._mlDirector = null;
      this.runner = null;
      this._runnerPoseInput = null;
    }

    this._enterPhase(0);
    if (this.modeTheme === 'city') this.phaseBanner.time = 0;
    this.paused = false;
    this.running = true;
    this._lastT = performance.now();
    this.pauseState.start(this._lastT);
    const generation = ++this._loopGeneration;
    this.onPauseChange?.(false);
    this.audio.startAmbient();
    if (this.modeTheme === 'city') this.audio?.startEngine?.();
    requestAnimationFrame((t) => this._loop(t, generation));
  }

  stop() {
    this.running = false;
    this.paused = false;
    this._loopGeneration += 1;
    this.audio.stopAmbient();
    this.audio?.stopEngine?.();
    this.scene.reset();
    this.onPauseChange?.(false);
    this._idleRender();
  }

  async pause() {
    if (!this.running || this.paused) return false;
    this.paused = true;
    this.pauseState.pause(performance.now());
    const snapshot = this.modeTheme === 'city' ? this.poseInput.getSnapshot?.() : null;
    neutralizePausedRacingInput(this.city, snapshot);
    this.audio.stopAmbient();
    this.audio?.stopEngine?.();
    this.onPauseChange?.(true);
    await this.poseInput.suspend?.();
    return true;
  }

  async resume() {
    if (!this.running || !this.paused) return false;
    await this.poseInput.resume?.();
    const snapshot = this.modeTheme === 'city' ? this.poseInput.getSnapshot?.() : null;
    neutralizePausedRacingInput(this.city, snapshot);
    this.pauseState.resume(performance.now());
    this._lastT = performance.now();
    this.paused = false;
    this.audio.startAmbient();
    if (this.modeTheme === 'city') this.audio?.startEngine?.();
    this.onPauseChange?.(false);
    return true;
  }

  async restart() {
    if (!this.running) return false;
    const status = this.diff;
    const mode = this.mode;
    const controlMode = this.controlMode;
    const weather = this.weatherMode;
    const bodyDifficultyPolicy = this.bodyDifficultyPolicy;
    const racingSceneMode = this.racingSceneMode;
    if (this.paused) await this.poseInput.resume?.();
    this.start({ status, mode, controlMode, weather, bodyDifficultyPolicy, racingSceneMode });
    return true;
  }

  _applyTheme(theme) {
    this.scene.setTheme?.(theme);
  }

  _loadHudArt() {
    const root = 'assets/second_game/ui';
    const make = (name) => {
      const img = new Image();
      img.src = `${root}/${name}`;
      return img;
    };
    if (typeof FontFace !== 'undefined' && document?.fonts) {
      const face = new FontFace('Kenney Future', `url("${root}/Kenney%20Future.ttf")`);
      face.load().then((font) => document.fonts.add(font)).catch(() => {});
    }
    return {
      panel: make('hud_panel_blue.png'),
      bar: make('hud_bar_blue.png'),
      crosshair: make('hud_crosshair_blue.png'),
    };
  }

  _enterPhase(i) {
    this.phaseIndex = i;
    this.phaseElapsed = 0;
    const p = PHASES[i];
    this.spawner.setPhase(p.key);
    if (this.modeTheme === 'city') {
      const racingPhases = [
        {
          text: '比赛开始',
          sub: this.controlMode === 'keyboard'
            ? 'W 加速 · A/D 选择线路'
            : this.controlMode === 'gesture'
              ? '张开手掌加速 · 向左移动向左变道 · 向右移动向右变道 · 同方向可连续变道 · 握拳刹车'
              : '自动巡航 · 轻轻侧倾选择线路',
        },
        { text: '超车窗口', sub: '观察前车位置，选择空闲线路完成超越' },
        { text: '高速赛段', sub: '弯前调整线路，出弯后使用冲刺' },
        { text: '最后冲刺', sub: '保持油门，向终点完成最后推进' },
      ];
      this.phaseBanner = { ...racingPhases[i], time: i === 0 ? 1.5 : 1.2 };
      return;
    }
    this.phaseBanner = { text: `第 ${i + 1} 阶段 · ${p.name}`, sub: p.hint, time: 2.6 };
  }

  _loop(t, generation = this._loopGeneration) {
    if (!this.running || generation !== this._loopGeneration) return;
    const dt = this.pauseState.frame(t);
    this._lastT = t;
    if (dt != null) this._update(dt);
    if (dt != null && this.onControlSnapshot && this.currentControls
      && t - this._lastControlSnapshotAt >= 100) {
      this._lastControlSnapshotAt = t;
      this.onControlSnapshot(this.currentControls);
    }
    if (dt != null && this.onAgentSnapshot && t - this._lastAgentSnapshotAt >= 300) {
      this._lastAgentSnapshotAt = t;
      const pose = this.poseInput.getSnapshot?.() || {};
      const trackingSafety = advanceTrackingLossSafety({
        controlMode: resolveTrackingSafetyMode(this.controlMode, pose.mode),
        tracking: pose.tracking,
        lostSince: this._trackingLostSince,
        now: t,
      });
      this._trackingLostSince = trackingSafety.lostSince;
      if (trackingSafety.shouldHardPause && !this.paused) {
          const pauseRequested = requestGamePause(this, (error) => {
            console.error('暂停姿态输入失败', error);
          });
          if (pauseRequested) {
            this.onSafetyEvent?.({ type: 'tracking-lost', title: '未识别到身体', message: '游戏已硬暂停。请重新站回识别区域，完整入镜后再继续。' });
          }
      }
      const failures = this.modeTheme === 'city'
        ? (this.city?.collisions || 0)
        : this.modeTheme === 'fantasy'
          ? (this.runner?.collisions || 0)
          : (this.scoreboard?.darkHits || 0);
      if (failures >= this._lastAdaptiveFailureCount + 3) {
        this._lastAdaptiveFailureCount = failures;
        if (this.diff) { this.diff.speedMul = Math.max(0.62, (this.diff.speedMul || 1) * 0.85); this.diff.spawnMul = Math.max(0.68, (this.diff.spawnMul || 1) * 0.88); }
        this.onSafetyEvent?.({ type: 'adaptive-downgrade', title: '已自动降低难度', message: '检测到连续失败，Agent 已降低速度和目标密度，并增加容错。' });
      }
      this.onAgentSnapshot({
        phase: 'playing', theme: this.modeTheme, controlMode: pose.mode,
        elapsedSec: this.elapsed,
        pose: {
          tracking: pose.tracking, warning: pose.warning,
          framingStatus: pose.framingStatus, framingMessage: pose.framingMessage,
          steeringAvailable: pose.steeringAvailable, steppingAvailable: pose.steppingAvailable,
          boostAvailable: pose.boostAvailable, steer: pose.steer,
          stepRate: pose.stepRate, handsRaised: pose.handsRaised,
          throttle: pose.throttle, brake: pose.brake,
          gesture: pose.gesture, palmQuality: pose.palmQuality,
          racingPrediction: pose.racingPrediction || null,
        },
        gameplay: this.modeTheme === 'city'
          ? {
            speed: this.city?.forwardPace,
            gear: this.city?.powertrain?.gear,
            engineRpm: this.city?.powertrain?.rpm,
            combo: this.city?.combo,
            collisions: this.city?.collisions,
            bodyDifficulty: this.bodyDifficulty?.level || null,
            bodyActionBonuses: this.city?.bodyActionBonuses || 0,
            sharedControl: this.city?.sharedControl || null,
          }
          : this.modeTheme === 'fantasy'
            ? { speed: this.runner?.speed, distance: this.runner?.distance, coins: this.runner?.coins, collisions: this.runner?.collisions }
            : {},
      });
    }
    this._render();
    requestAnimationFrame((tt) => this._loop(tt, generation));
  }

  _update(dt) {
    let gameplayDt = dt;
    if (this.modeTheme === 'city' && this.raceStartSequence && !this.raceStartSequence.complete) {
      this.raceStartSequence = advanceRacingStartSequence(this.raceStartSequence, dt);
      if (this.raceStartSequence.cue === 'GO!') this.audio?.raceStart?.();
      else if (this.raceStartSequence.cue) this.audio?.countTick?.();
      if (this.raceStartSequence.justStarted) {
        this.phaseBanner = {
          text: '比赛开始',
          sub: this.controlMode === 'keyboard'
            ? '平顺给油，观察小地图进入第一个弯道'
            : this.controlMode === 'gesture'
              ? '保持张手推进，移动手掌选择线路；每次移动触发一次换道，同方向可连续换道'
              : '保持舒适节奏，AI 会协助稳定循迹',
          time: 1.5,
        };
      }
      if (this.raceStartSequence.locked) gameplayDt = 0;
    }
    this.elapsed += gameplayDt;
    this.phaseElapsed += gameplayDt;

    this.frame = this.pose.getFrame(W, H);          // 2D：动作判定/速度
    this.world = this.pose.getWorld();              // 3D：碰撞 + 程序化角色
    this.image = this.pose.getImage();              // 归一化图像点：Kalidokit 驱动 VRM

    if (this.frame.detected) {
      this.detector.update(this.frame);
      const live = stabilityFromSpeed(this.frame.speed);
      this.scoreboard.sampleStability(live);
      this.scoreboard.sampleRelax(relaxFromSpeed(this.frame.speed));
      this.gauge += (live - this.gauge) * 0.08;
    }

    if (this.modeTheme === 'city') {
      const controls = this.poseInput.getSnapshot();
      this.currentControls = controls;
      this.weatherState = this.racingWeather?.update?.(dt) || this.weatherState;
      if (this.raceStartSequence?.locked) this._holdCityAtStart(dt, controls);
      else this._updateCity(gameplayDt, controls);
      this.scene.setRacingWeather?.(this.weatherState);
      this.scene.setCityState({
        secondsLeft: this.totalSeconds - this.elapsed,
        lane: this.city.lane,
        lateralOffset: this.city.lateralOffset,
        targetLateralOffset: this.city.targetLateralOffset,
        lateralVelocity: this.city.lateralVelocity,
        steeringAngle: this.city.steeringAngle,
        vehicleHeading: this.city.vehicleHeading,
        headingError: this.city.headingError,
        yawRate: this.city.yawRate,
        slipAngle: this.city.slipAngle,
        forwardPace: this.city.forwardPace,
        longitudinalAcceleration: this.city.longitudinalAcceleration,
        steeringAssist: this.city.steeringAssist,
        assistedSteer: this.city.assistedSteer,
        curveSeverity: this.city.curveSeverity,
        assistedControl: this.city.assistedControl,
        sharedAssistWeight: this.city.sharedControl?.assistWeight || 0,
        sharedCollisionRisk: this.city.sharedControl?.risk?.collisionProbability || 0,
        sharedSafetyActive: this.city.sharedControl?.safetyActive === true,
        sharedPlayerSkill: this.city.sharedControl?.playerSkill || 0,
        bodyDifficulty: this.bodyDifficulty?.level || null,
        bodyActionProgress: this.bodyDifficulty?.actionProgress || 0,
        speed: this.city.speed,
        boost: this.city.boost,
        energy: this.city.energy,
        distance: this.city.distance,
        trackDistance: this.city.trackDistance,
        lap: this.city.lap,
        lapProgress: this.city.lapProgress,
        shake: this.city.shake,
        position: this.city.position,
        totalCars: this.city.totalCars,
        rivals: this.city.rivals,
        engineRpm: this.city.powertrain?.rpm,
        gear: this.city.powertrain?.gear,
        throttle: this.city.powertrain?.throttle,
        brake: this.city.powertrain?.brake,
        engineLoad: this.city.powertrain?.engineLoad,
        wheelSlip: this.city.powertrain?.wheelSlip,
        shiftKick: this.city.powertrain?.shiftKick,
      });
    }
    if (this.modeTheme === 'ninja') {
      this._updateNinja(dt);
    }

    // 镜像湖：每帧运行识别器和导演
    if (this.modeTheme === 'fantasy' && this.runner) this._updateFantasyRunner(dt);
    if (false) {
      const { events, metrics, valid } = this._mlDetector.update(this.frame, this.world);
      this._mlDetector.setDifficulty(this._mlDirector.difficulty);
      this._mlDirector.update(events, metrics, valid, dt);

      // 将世界事件转发给 3D 场景
      for (const ev of this._mlDirector.worldEvents) {
        this.scene.mirrorLake?.applyEvent(ev);
        // 阶段切换时更新 3D 可见组
        if (ev.type === 'stageChange') {
          this.scene.mirrorLake?.setStage(ev.stage);
        }
      }

      // Agent 提示显示计时
      if (this._mlDirector.agentHint) {
        this._mlAgentHint = this._mlDirector.agentHint;
        this._mlHintTimer = 4;
      }
      if (this._mlHintTimer > 0) this._mlHintTimer -= dt;
      else this._mlAgentHint = '';

      // 关卡全部完成时触发结算
      if (this._mlDirector.done && this.running) this._finish();
    }
    if (this.damageShake > 0) this.damageShake = Math.max(0, this.damageShake - dt * 2.8);

    this.scene.updateAvatar(this.world, this.image, this._rootOffset(), dt);
    const detected = this.frame.detected && !!this.world;

    const worldDt = this.modeTheme === 'city' ? gameplayDt : dt;
    this.spawner.update(worldDt);
    this.scene.updateTargets(worldDt);

    // 星星保持判定
    for (const t of this.scene.targets) {
      if (t.type !== 'star' || t.lit) continue;
      const active = detected && this.detector.isActive(t.action, this.frame);
      if (active) t.progress += (dt * 1000) / HOLD_MS;
      else t.progress = Math.max(0, t.progress - (dt * 1000) / HOLD_MS * 0.6);
      if (t.progress >= 1) { t.progress = 1; t.lit = true; this._onStarComplete(t); }
    }

    // Racing collisions are world-state physics and must not depend on a
    // camera/Pose frame. Keyboard mode previously drove straight through every
    // obstacle whenever no person was detected.
    if (this.modeTheme === 'city') this._interactionsCity();
    else if (detected) this._interactions();

    for (const p of this.particles) p.update(dt);
    for (const f of this.floats) f.update(dt);
    for (const p of this.popups) p.age += dt;
    this.particles = this.particles.filter((p) => p.alive);
    this.floats = this.floats.filter((f) => f.alive);
    this.popups = this.popups.filter((p) => p.age < p.life);

    if (this.damageFlash > 0) this.damageFlash -= dt * 2;
    if (this.phaseBanner.time > 0) this.phaseBanner.time -= gameplayDt;

    const finishByLap = this.modeTheme === 'city' && this.racingSceneProfile?.finishByLap === true;
    const remain = Math.ceil(this.totalSeconds - this.elapsed);
    const whole = Math.floor(this.elapsed);
    if (whole !== this._lastWholeSecond) {
      this._lastWholeSecond = whole;
      if (!finishByLap && remain <= 3 && remain > 0) this.audio.countTick();
    }

    if (this.phaseElapsed >= this.phaseDurations[this.phaseIndex] && this.phaseIndex < PHASES.length - 1) {
      this._leavePhase(PHASES[this.phaseIndex].key);
      this._enterPhase(this.phaseIndex + 1);
    }

    if (!finishByLap && this.elapsed >= this.totalSeconds) this._finish();
    if (finishByLap && this.city?.lap >= 1 && this.running) this._finish();
  }

  // 由 2D 图像推算角色整体平移：左右移动（髋部水平位置）+ 下蹲（肩部相对基线下降）
  _rootOffset() {
    const f = this.frame;
    if (!f || !f.detected || !f.hipMid) return { x: 0, y: 0 };
    const hx = f.hipMid.x / W;                       // 0..1（已镜像）
    const rootX = Math.max(-1.0, Math.min(1.0, (hx - 0.5) * 1.8));
    let crouch = 0;
    if (f.shoulderMid && this.detector.baselineShoulderY != null) {
      crouch = (f.shoulderMid.y - this.detector.baselineShoulderY) / (H * 0.14);
      crouch = Math.max(0, Math.min(1, crouch));
    }
    return { x: rootX, y: -crouch * 0.4 };
  }

  _leavePhase(key) {
    if (key === 'stretch') this.scene.clearType('star');
    if (key === 'dodge') this.scene.clearType('dark');
    if (key === 'relax') this.scene.clearType('chime');
  }

  _updateFantasyRunner(dt) {
    if (this.controlMode === 'keyboard') {
      const keyboard = getFantasyRunnerKeyboardInput(
        this.poseInput.getSnapshot?.() || {},
        this._runnerKeyboardEvents,
      );
      this._runnerKeyboardEvents = {
        jumpEventId: keyboard.jumpEventId,
        resetEventId: keyboard.resetEventId,
      };
      if (keyboard.reset) {
        this.runner.lane = 1;
        this.runner.laneCooldown = 0;
        this.runner._leanDirection = 0;
      }
      this.runner.applyInput({
        lean: keyboard.lean,
        jump: keyboard.jump,
        slide: keyboard.slide,
      });
      this.runner.advance(dt);
      this._resolveFantasyRunnerWorld(dt);
      return;
    }
    const controls = this.poseInput.getSnapshot?.() || {};
    this.currentControls = controls;
    const poseInput = this._runnerPoseInput?.update({
      frame: this.frame,
      controls,
      now: performance.now(),
    }) || { lean: 0, jump: false, slide: false };

    this.runner.applyInput({
      lean: poseInput.lean,
      jump: poseInput.jump,
      slide: poseInput.slide,
    });
    this.runner.advance(dt);

    this._resolveFantasyRunnerWorld(dt);
  }

  _resolveFantasyRunnerWorld(dt) {
    this.scene.setFantasyRunnerState?.(this.runner.snapshot());
    const events = this.scene.advanceFantasyRunner?.(dt) || [];
    for (const event of events) {
      if (event.type === 'coin') {
        if (this.runner.collectCoin(event.lane)) {
          this.audio.collect();
          this._burstAt({ x: [-1.45, 0, 1.45][event.lane], y: 0.85, z: -0.1 }, '#f5bd52');
          if (this.runner.combo > 0 && this.runner.combo % 6 === 0) {
            this._runnerHint = `连击倍率 x${this.runner.multiplier}`;
            this._runnerHintTimer = 1.25;
          }
        }
        continue;
      }
      if (event.type === 'challenge') {
        const outcome = this.runner.resolveChallenge(event);
        if (outcome === 'caught') {
          this.damageFlash = 1.25;
          this.damageShake = 1.2;
          this._runnerHint = '守卫追上来了';
          this._runnerHintTimer = 1.4;
          this.audio.warn();
        } else if (outcome === 'hit') {
          this.damageFlash = 1;
          this.damageShake = 1;
          this._runnerHint = '跌倒 · 守卫逼近';
          this._runnerHintTimer = 1.2;
          this.audio.warn();
        } else {
          this._runnerHint = `完美闪避 · x${this.runner.multiplier}`;
          this._runnerHintTimer = 1.05;
          this.audio.chime();
        }
        continue;
      }
      if (event.type === 'section') {
        const names = { canopy: '雨林甬道', fire: '燃火祭坛', moon: '月影高台' };
        this._runnerHint = names[event.zone] || '遗迹深处';
        this._runnerHintTimer = 2.2;
      }
    }
    this.scoreboard.score = this.runner.score;
    this._runnerHintTimer = Math.max(0, (this._runnerHintTimer || 0) - dt);
    if (this._runnerHintTimer <= 0) this._runnerHint = '';
    this.scene.setFantasyRunnerState?.(this.runner.snapshot());
  }

  _holdCityAtStart(dt, controls = {}) {
    const boostEventId = Math.max(0, Math.trunc(Number(controls.boostEventId) || 0));
    const resetEventId = Math.max(0, Math.trunc(Number(controls.resetEventId) || 0));
    this.city.lastBoostEventId = Math.max(this.city.lastBoostEventId || 0, boostEventId);
    this.city.lastResetEventId = Math.max(this.city.lastResetEventId || 0, resetEventId);
    const bodyThrottle = Number.isFinite(controls.throttle)
      ? controls.throttle
      : Math.min(1, Math.max(0, Number(controls.stepRate) || 0) / RACING_GAMEPLAY.fullStepRate);
    this.city.speed = 0;
    this.city.steer = 0;
    this.city.forwardPace = 0;
    this.city.longitudinalAcceleration = 0;
    this.city.powertrain = advanceRacingPowertrain(
      this.city.powertrain,
      { targetSpeedMps: 0, throttle: bodyThrottle, brake: 1, hold: true },
      dt,
    );
    this.audio?.updateEngine?.({
      rpm: this.city.powertrain.rpm,
      throttle: this.city.powertrain.throttle,
      speedMps: 0,
      engineLoad: this.city.powertrain.engineLoad,
      wheelSlip: 0,
    });
  }

  _updateCity(dt, controls) {
    if (!this.city) {
      this.city = {
        lane: 1, steer: 0, intentSteer: 0, speed: 0, boost: 0, distance: 0, energy: 0, combo: 0,
        lateralOffset: 0, targetLateralOffset: 0, lateralVelocity: 0, steeringAngle: 0, recentering: false,
        vehicleHeading: null, headingError: 0, yawRate: 0, slipAngle: 0,
        forwardPace: 0, longitudinalAcceleration: 0,
        steeringAssist: 0, assistedSteer: 0, curveSeverity: 0, assistedControl: false,
        laneSwitches: 0, collisions: 0, avgSpeed: 0, shake: 0, lastLaneSwitch: 0,
        kneeMotion: 0, stepCount: 0, lastBoostEventId: 0, lastResetEventId: 0,
        trackDistance: 0, previousTrackDistance: 0, previousLateralOffset: 0,
        lap: 0, lapProgress: 0,
        bodyActionBonuses: 0,
        powertrain: createRacingPowertrainState(),
        lastEdgeCollisionAt: -10, lastRivalCollisionAt: -10, collisionGhostUntil: 0,
      };
    }

    this.city.previousTrackDistance = this.city.trackDistance;
    this.city.previousLateralOffset = this.city.lateralOffset;
    const previousRivals = new Map((this.city.rivals || []).map((rival) => [rival.id, rival]));

    const inputResult = applyRacingControls(
      this.city,
      controls,
      performance.now(),
      RACING_GAMEPLAY,
    );
    const basicMode = this.racingSceneMode === 'basic';
    const keyboardMode = this.controlMode === 'keyboard';
    const basicPalmLane = basicMode ? getBasicLaneFromPalmPosition(controls) : null;
    const basicLaneCommand = basicMode
      ? (keyboardMode
        ? updateKeyboardLaneTarget(this.city, {
          steerEventId: controls?.steerEventId,
          steerEventDirection: controls?.steerEventDirection ?? controls?.steerDirection,
        })
        : updateBasicLaneCommand(this.city, controls))
      : null;
    if (basicLaneCommand) {
      this.city.basicTargetLane = basicLaneCommand.targetLane;
      this.city.basicLaneInputDirection = basicLaneCommand.inputDirection;
      this.city.steer = basicLaneCommand.inputDirection;
      this.city.intentSteer = basicLaneCommand.inputDirection;
      this.city.basicPalmLane = basicPalmLane;
      if (keyboardMode) {
        this.city.keyboardTargetLane = basicLaneCommand.targetLane;
        this.city.lastKeyboardSteerEventId = basicLaneCommand.eventId;
      }
    }
    if (keyboardMode && !basicMode) {
      const keyboardLaneCommand = updateKeyboardLaneTarget(this.city, {
        steerEventId: controls?.steerEventId,
        steerEventDirection: controls?.steerEventDirection ?? controls?.steerDirection,
      });
      this.city.keyboardTargetLane = keyboardLaneCommand.targetLane;
      this.city.lastKeyboardSteerEventId = keyboardLaneCommand.eventId;
      this.city.steer = keyboardLaneCommand.inputDirection;
      this.city.intentSteer = keyboardLaneCommand.inputDirection;
    }
    const minimumSpeed = ['keyboard', 'gesture'].includes(this.controlMode) ? 0.12 : 0.8;
    this.city.speed = Math.max(minimumSpeed, Math.min(3.5, this.city.speed));
    const nearestRivalGap = Math.min(
      Number.POSITIVE_INFINITY,
      ...(this.city.rivals || []).map((rival) => Math.abs(
        getRacingRelativeDistance(rival.distance, this.city.trackDistance),
      )),
    );
    const curveSeverity = this.racingSceneProfile?.circuit
      ? getRacingCurveSeverity(this.city.trackDistance) : 0;
    const safeActionWindow = curveSeverity < 0.24
      && nearestRivalGap > 7;
    if (this.bodyDifficultyAI) {
      const adaptive = this.bodyDifficultyAI.update({
        controls: { ...controls, safeActionWindow },
        nowMs: this.elapsed * 1000,
        collisions: this.city.collisions,
      });
      this.bodyDifficulty = adaptive;
      if (adaptive.changed) {
        this._popup(`AI 难度切换：${adaptive.label}`, adaptive.profile.color);
      }
      if (applyRacingBodyActionReward(this.city, this.scoreboard, adaptive.actionEvent)) {
        this.city.bodyActionBonuses += 1;
        this._popup(`${adaptive.actionEvent.label} +${adaptive.actionEvent.energy} 能量`, adaptive.profile.color);
        this.audio?.star?.();
      }
    }
    if (this.racingSharedController) {
      const riskObjects = [
        ...(this.city.rivals || []).map((rival) => ({
          ...rival,
          type: 'rival',
          kind: 'traffic',
          halfLength: 1.15,
          halfWidth: 0.55,
        })),
        ...(this.scene.cityTargets || [])
          .filter((target) => target.type === 'obstacle' && !target.dead && !target.hit)
          .map((target) => ({
            ...target,
            distance: target.trackDistance,
            kind: target.kind || 'obstacle',
            speed: 0,
          })),
      ];
      this.city.sharedControl = this.racingSharedController.update({
        city: this.city,
        controls,
        objects: riskObjects,
        curveSeverity,
        speedMps: this.city.powertrain?.speedMps || this.city.forwardPace || 0,
        deltaTime: dt,
      });
      this.city.steer = this.city.sharedControl.finalSteer;
      if (this.city.sharedControl.nearMissEvent) {
        this.city.combo += 1;
        this.scoreboard.score += this.city.sharedControl.nearMissEvent.score;
        this._popup(`${this.city.sharedControl.nearMissEvent.label} +${this.city.sharedControl.nearMissEvent.score}`, '#8fe0ff');
        this.audio?.star?.();
      }
    } else {
      this.city.sharedControl = null;
    }
    const controlProfile = getRacingControlProfile({
      controlMode: this.controlMode,
      trackDistance: this.racingSceneProfile?.circuit ? this.city.trackDistance : 0,
      speed: this.city.speed,
      boost: this.city.boost,
      visibility: this.weatherState?.visibility ?? 1,
      bodyDifficulty: this.bodyDifficulty?.level || null,
    });
    const driverThrottle = Number.isFinite(controls?.throttle)
      ? controls.throttle : this.city.kneeMotion;
    this.city.powertrain = advanceRacingPowertrain(
      this.city.powertrain,
      {
        targetSpeedMps: controlProfile.forwardPace,
        throttle: driverThrottle,
        brake: Math.max(
          Number(controls?.brake) || 0,
          Number(this.city.racingPrediction?.brakeAssist) || 0,
          Number(this.city.sharedControl?.brakeAssist) || 0,
        ),
        grip: this.weatherState?.grip ?? 1,
        steer: this.city.steer,
        boost: this.city.boost,
        assistedThrottle: !['keyboard', 'gesture'].includes(this.controlMode),
      },
      dt,
    );
    if (this.city.powertrain.shifted) this.audio?.gearShift?.();
    this.audio?.updateEngine?.({
      rpm: this.city.powertrain.rpm,
      throttle: this.city.powertrain.throttle,
      speedMps: this.city.powertrain.speedMps,
      engineLoad: this.city.powertrain.engineLoad,
      wheelSlip: this.city.powertrain.wheelSlip,
    });
    const trackPace = this.city.powertrain.speedMps;
    const steering = basicMode
      ? advanceBasicLaneVehicle(this.city, basicLaneCommand || {
        targetLane: this.city.basicTargetLane,
        inputDirection: 0,
        changed: false,
      }, trackPace, dt)
      : advanceRacingVehicleDynamics(
        this.city,
        {
          steer: this.city.steer,
          forwardPace: trackPace,
          grip: this.weatherState?.grip ?? 1,
          reset: inputResult.resetTriggered,
          steeringAssist: controlProfile.steeringAssist,
          steeringScale: controlProfile.steeringScale,
          maximumSteeringAngle: controlProfile.maximumSteeringAngle,
          steeringResponse: controlProfile.steeringResponse,
          digitalPathAssist: controlProfile.digitalPathAssist,
          targetShiftRate: controlProfile.targetShiftRate,
          targetLateralOffset: this.city.sharedControl?.targetLateralOffset,
          ...(keyboardMode && this.city.keyboardTargetLane != null
            ? { targetLateralOffset: BASIC_RACING_LANE_CENTERS[this.city.keyboardTargetLane] }
            : {}),
          laneAttraction: this.city.sharedControl?.laneAttraction,
          sharedControlActive: this.city.sharedControl != null,
        },
        dt,
      );
    this.city.trackDistance = steering.trackDistance;
    this.city.distance = steering.distance;
    this.city.lateralOffset = steering.lateralOffset;
    this.city.lateralVelocity = steering.lateralVelocity;
    this.city.steeringAngle = steering.steeringAngle;
    this.city.vehicleHeading = steering.vehicleHeading;
    this.city.headingError = steering.headingError;
    this.city.yawRate = steering.yawRate;
    this.city.slipAngle = steering.slipAngle;
    this.city.forwardPace = steering.forwardPace;
    this.city.longitudinalAcceleration = this.city.powertrain.accelerationMps2;
    this.city.targetLateralOffset = steering.targetLateralOffset;
    this.city.assistedSteer = steering.assistedSteer;
    this.city.steeringAssist = controlProfile.steeringAssist;
    this.city.curveSeverity = controlProfile.curveSeverity;
    this.city.assistedControl = controlProfile.assisted;
    this.city.highestSpeed = Math.max(this.city.highestSpeed, trackPace);
    this.city.avgSpeed = this.city.avgSpeed * 0.98 + trackPace * 0.02;
    this.city.recentering = steering.recentering;
    this.city.lane = steering.lane;
    if (steering.laneChanged) {
      this.city.laneSwitches += 1;
      this.city.lastLaneSwitch = performance.now();
    }
    if (steering.edgeImpact && this.elapsed - (this.city.lastEdgeCollisionAt || -10) > 0.8) {
      this.city.lastEdgeCollisionAt = this.elapsed;
      this.city.collisions += 1;
      this.city.speed *= controlProfile.edgeSpeedRetain;
      this.city.powertrain = applyRacingPowertrainImpact(this.city.powertrain, controlProfile.edgeSpeedRetain);
      this.city.shake = controlProfile.assisted ? 0.3 : 0.78;
      this.damageFlash = controlProfile.assisted ? 0.2 : 0.58;
      this._popup('赛道边界碰撞', '#ff9ab0');
      this.audio?.warn();
    }

    // 保留主项目既有速度上限、距离、计分和碰撞所依赖的状态语义。
    this.city.lap = Math.floor(this.city.trackDistance / RACING_TRACK_LENGTH);
    this.city.lapProgress = this.city.lap >= 1 ? 1
      : Math.min(1, (this.city.trackDistance % RACING_TRACK_LENGTH) / RACING_TRACK_LENGTH);
    if (this.racingSceneProfile?.competition && !this.racingCompetition) {
      this.racingCompetition = createRacingCompetition();
    }
    if (this.racingCompetition) {
      updateRacingCompetition(
        this.racingCompetition,
        this.city.trackDistance,
        dt,
        {
          ...this.weatherState,
          playerSpeed: this.city.forwardPace,
          playerLateralOffset: this.city.lateralOffset,
          bodyDifficulty: this.bodyDifficulty?.level || null,
        },
      );
    }
    const competition = this.racingCompetition
      ? getCompetitionSnapshot(this.racingCompetition)
      : { position: 1, totalCars: 1, rivals: [] };
    this.city.position = competition.position;
    this.city.totalCars = competition.totalCars;
    this.city.rivals = competition.rivals;
    const rivalCollision = this.racingSceneProfile?.competition
      && this.elapsed >= (this.city.collisionGhostUntil || 0)
      ? competition.rivals.find((rival) => detectSweptRacingCollision(
      {
        distance: this.city.previousTrackDistance,
        lateralOffset: this.city.previousLateralOffset,
        halfLength: 1.25,
        halfWidth: 0.58,
      },
      {
        distance: this.city.trackDistance,
        lateralOffset: this.city.lateralOffset,
        halfLength: 1.25,
        halfWidth: 0.58,
      },
      {
        distance: previousRivals.get(rival.id)?.distance ?? rival.distance,
        lateralOffset: previousRivals.get(rival.id)?.lateralOffset ?? rival.lateralOffset,
        halfLength: 1.15,
        halfWidth: 0.55,
      },
      {
        distance: rival.distance,
        lateralOffset: rival.lateralOffset,
        halfLength: 1.15,
        halfWidth: 0.55,
      },
    ).hit) : null;
    if (rivalCollision && this.elapsed - (this.city.lastRivalCollisionAt || -10) > 0.8) {
      this.city.lastRivalCollisionAt = this.elapsed;
      this.city.collisionGhostUntil = this.elapsed + 0.72;
      this.city.collisions += 1;
      this.city.speed *= this.city.assistedControl ? 0.84 : 0.7;
      this.city.powertrain = applyRacingPowertrainImpact(
        this.city.powertrain,
        this.city.assistedControl ? 0.86 : 0.72,
      );
      const separationDirection = Math.sign(this.city.lateralOffset - rivalCollision.lateralOffset)
        || (this.city.steer >= 0 ? 1 : -1);
      const separationDistance = this.city.assistedControl ? 0.2 : 0.34;
      this.city.lateralOffset = Math.max(
        -RACING_DRIVABLE_HALF_WIDTH,
        Math.min(RACING_DRIVABLE_HALF_WIDTH, this.city.lateralOffset + separationDirection * separationDistance),
      );
      this.city.lateralVelocity = separationDirection * (this.city.assistedControl ? 0.48 : 1.1);
      this.city.shake = this.city.assistedControl ? 0.32 : 0.72;
      this.damageFlash = this.city.assistedControl ? 0.24 : 0.56;
      this._popup(`车辆接触 · ${rivalCollision.id}`, '#ff9ab0');
      this.audio?.warn();
    }
    this.city.shake = Math.max(0, this.city.shake * 0.85 - dt * 0.2);
    this.scoreboard.score += Math.floor(dt * (1.2 + this.city.speed * 0.8));
  }

  // 忍者闪避仍使用基础躯干倾斜；赛车模式不再调用此旧算法。
  _leanValue(f) {
    if (!f.shoulderMid || !f.hipMid) return 0;
    const rawLean = (f.shoulderMid.x - f.hipMid.x) / (f.shoulderWidth || 1);
    if (!Number.isFinite(this._lastLean)) this._lastLean = rawLean;
    this._lastLean = this._lastLean * 0.7 + rawLean * 0.3;
    return this._lastLean;
  }

  _updateNinja(dt) {
    if (!this.ninja) this.ninja = { blocks: 0, dodges: 0, shield: 0, hits: 0, combo: 0, aura: 0, progress: 0, avgReaction: 0, blockCount: 0, dodgeCount: 0, hitCount: 0, shieldTimer: 0 };
    const active = this.detector.isActive('handsUp', this.frame) || this.detector.isActive('armsOpen', this.frame);
    if (active) {
      this.ninja.shield = Math.min(1, this.ninja.shield + dt * 1.8);
      this.ninja.aura = Math.min(1, this.ninja.aura + dt * 2);
      this.ninja.shieldTimer = Math.min(1, this.ninja.shieldTimer + dt * 1.4);
    } else {
      this.ninja.shield = Math.max(0, this.ninja.shield - dt * 1.2);
      this.ninja.aura = Math.max(0, this.ninja.aura - dt * 1.4);
      this.ninja.shieldTimer = Math.max(0, this.ninja.shieldTimer - dt * 1.2);
    }
    this.ninja.progress += dt * 0.95;
    this.ninja.avgReaction = this.ninja.avgReaction * 0.98 + (active ? 1 : 0) * 0.02;
    this.ninja.combo = this.scoreboard.combo || 0;
    this.scene.shieldAura.material.opacity = Math.max(this.scene.shieldAura.material.opacity * 0.92, this.ninja.shield * 0.75);
    this.scene.ninjaPulse = Math.max(this.scene.ninjaPulse || 0, this.ninja.aura);
  }

  _interactions() {
    if (this.modeTheme === 'city') return this._interactionsCity();
    if (this.modeTheme === 'fantasy') return;
    if (this.modeTheme === 'ninja') return this._interactionsNinja();
    const { left, right, body } = this.scene.getWrists();
    const wrists = [];
    if (left) wrists.push({ v: left, hand: 'left' });
    if (right) wrists.push({ v: right, hand: 'right' });

    for (const t of this.scene.targets) {
      if (t.dead) continue;

      if (t.type === 'cloud' || t.type === 'bubble') {
        if (t.collected) continue;
        for (const w of wrists) {
          if (w.v.distanceTo(t.mesh.position) <= t.radius + HAND_HIT) {
            const base = t.type === 'bubble' ? 15 : 10;
            const r = this.scoreboard.collect(t.type, base, w.hand);
            t.collected = true;
            this._burstAt(t.mesh.position, t.type === 'bubble' ? '#9ad7ff' : '#bfe3ff', `+${r.gained}`, '#ffffff');
            if (r.combo > 1 && r.combo % 4 === 0) this._popup('Nice!!', '#ffe27a');
            (t.type === 'bubble' ? this.audio.bubble() : this.audio.collect());
            break;
          }
        }
      } else if (t.type === 'chime') {
        if (t.collected) continue;
        for (const w of wrists) {
          if (w.v.distanceTo(t.mesh.position) <= t.radius + HAND_HIT) {
            const stab = stabilityFromSpeed(this.frame.speed);
            const pts = 30 + Math.round(stab * 40);
            const r = this.scoreboard.collect('chime', pts, w.hand);
            t.collected = true;
            this._burstAt(t.mesh.position, '#9be7c4', `+${r.gained}`, '#c9ffe6');
            this.audio.chime();
            break;
          }
        }
      } else if (t.type === 'dark') {
        if (t.flash > 0) continue;
        let hit = false;
        for (const bp of body) {
          if (bp.distanceTo(t.mesh.position) <= t.radius + BODY_R) { hit = true; break; }
        }
        if (hit) {
          this.scoreboard.hitByDark(12);
          t.flash = 1;
          this.damageFlash = 1;
          const s = this.scene.project(t.mesh.position);
          this.floats.push(new FloatText(s.x, s.y, '压力 -12', '#ffd2dd'));
          this._popup('Oops!', '#ff9ab0');
          this.audio.warn();
        }
      }
    }
  }

  _interactionsCity() {
    if (!this.scene.cityTargets) return;
    const worldDriving = this.scene.isRacingCircuitActive?.() === true;
    for (const t of this.scene.cityTargets) {
      if (t.dead) continue;
      const relativeDistance = worldDriving
        ? getRacingRelativeDistance(t.trackDistance, this.city.trackDistance)
        : t.mesh.position.z;
      t.relativeDistance = relativeDistance;
      t.z = relativeDistance;
      if ((worldDriving && relativeDistance < -12) || (!worldDriving && relativeDistance > 5)) {
        t.dead = true;
        continue;
      }
      const playerLateral = worldDriving
        ? this.city.lateralOffset
        : BASIC_RACING_LANE_CENTERS[this.city?.lane ?? 1];
      const targetLateral = worldDriving ? t.lateralOffset : t.mesh.position.x;
      const collision = worldDriving
        ? detectSweptRacingCollision(
          {
            distance: this.city.previousTrackDistance,
            lateralOffset: this.city.previousLateralOffset,
            halfLength: 1.25,
            halfWidth: 0.58,
          },
          {
            distance: this.city.trackDistance,
            lateralOffset: playerLateral,
            halfLength: 1.25,
            halfWidth: 0.58,
          },
          {
            distance: t.trackDistance,
            lateralOffset: targetLateral,
            halfLength: t.halfLength,
            halfWidth: t.halfWidth,
          },
        )
        : {
          hit: Math.abs(targetLateral - playerLateral) <= (t.halfWidth || 0.52)
            && Math.abs(relativeDistance) <= (t.halfLength || 0.6),
        };
      if (t.type === 'coin' && collision.hit) {
        t.dead = true;
        this.city.energy = Math.min(100, this.city.energy + 10);
        this.city.collectedEnergy += 1;
        this.scoreboard.score += 18;
        this.city.combo += 1;
        this._burstAt(t.mesh.position, '#ffe08a', '+能量', '#fff6c9');
        this.audio.collect();
      }
      if (t.type === 'boost' && collision.hit) {
        t.dead = true;
        this.city.boost = Math.min(1, this.city.boost + 0.35);
        this.city.speed = Math.min(3.2, this.city.speed + 0.35);
        this._burstAt(t.mesh.position, '#8fe0ff', '加速!', '#e6fbff');
        this.audio.star();
      }
      if (t.type === 'sign' && !t.triggered && Math.abs(relativeDistance) < 1.2) {
        t.triggered = true;
        this._popup('前方弯道', '#ffe08a');
      }
      if (t.type === 'curve' && !t.triggered && Math.abs(relativeDistance) < 1.2) {
        t.triggered = true;
        this._popup('注意弯道', '#ffd2dd');
      }
      if (t.type === 'obstacle' && collision.hit) {
        if (!t.hit) {
          t.hit = true;
          this.city.collisions += 1;
          this.scoreboard.hitByDark(8);
          this.city.speed = Math.max(
            this.controlMode === 'keyboard' ? 0.12 : 0.85,
            this.city.speed - (this.city.assistedControl ? 0.25 : 0.45),
          );
          this.city.powertrain = applyRacingPowertrainImpact(
            this.city.powertrain,
            this.city.assistedControl ? 0.86 : 0.68,
          );
          const separationDirection = Math.sign(playerLateral - targetLateral)
            || (this.city.steer >= 0 ? 1 : -1);
          const separationDistance = this.city.assistedControl ? 0.18 : 0.38;
          this.city.lateralOffset = Math.max(
            -RACING_DRIVABLE_HALF_WIDTH,
            Math.min(RACING_DRIVABLE_HALF_WIDTH, this.city.lateralOffset + separationDirection * separationDistance),
          );
          this.city.lateralVelocity = separationDirection * (this.city.assistedControl ? 0.5 : 1.25);
          this.city.shake = Math.min(1, this.city.shake + (this.city.assistedControl ? 0.3 : 0.78));
          this.damageFlash = this.city.assistedControl ? 0.22 : 0.65;
          this._popup('碰撞!', '#ff9ab0');
          this.audio.warn();
        }
      }
    }
  }

  _interactionsFantasy() {
    // 镜像湖模式：交互逻辑已全部移入 _mlDirector，此处仅保留旧粒子爆发反馈
    const ev = this._mlDirector?.worldEvents ?? [];
    for (const e of ev) {
      if (e.type === 'waveActionHit' || e.type === 'windRoundComplete' || e.type === 'vineAwaken') {
        const s = this.scene.project({ x: 0, y: 1.2, z: -1.5 });
        for (let i = 0; i < 12; i++) this.particles.push(new Particle(s.x, s.y, '#8fe0ff'));
        this.scene.triggerActionBurst(e.type, null);
      }
    }
  }
  _interactionsNinja() {
    for (const t of this.scene.ninjaTargets || []) {
      if (t.dead) continue;
      const active = this.detector.isActive(t.action, this.frame);
      const dodge = Math.abs((this.frame?.hipMid?.x || 0) - (t.x || 0)) > 80;
      if (t.type === 'attack') {
        const block = active;
        const evade = this._ninjaDodge(t);
        if (block) {
          t.dead = true;
          this.scoreboard.score += 16;
          this.scene.ninjaPulse = 1;
          this.scene.shieldAura.material.opacity = 0.9;
          this._burstAt(t.mesh.position, '#7fd1ff', '格挡', '#e6fbff');
          this.audio.chime();
          this.scene.triggerActionBurst('block', null);
        } else if (evade || dodge) {
          t.dead = true;
          this.scoreboard.score += 20;
          this.scene.ninjaPulse = 1;
          this._burstAt(t.mesh.position, '#ffd45e', '闪避', '#fff6c9');
          this.audio.star();
          this.scene.triggerActionBurst('evade', null);
        } else if (!t.hit) {
          t.hit = true;
          this.scoreboard.hitByDark(10);
          this.damageFlash = 1;
          this.damageShake = 1;
          this.scene.ninjaPulse = 1;
          this._popup('被击中', '#ff9ab0');
          this.audio.warn();
        }
      }
      if (t.type === 'shuriken') {
        if (active || this._ninjaOpenShield()) {
          t.dead = true;
          this.scoreboard.score += 18;
          this.scene.ninjaPulse = 1;
          this.scene.shieldAura.material.opacity = 0.7;
          this._burstAt(t.mesh.position, '#c89bff', '结界', '#efe0ff');
          this.audio.collect();
          this.scene.triggerActionBurst('shield', null);
        } else if (!t.hit) {
          t.hit = true;
          this.scoreboard.hitByDark(8);
          this.damageFlash = 1;
          this.damageShake = 1;
          this._popup('手里剑', '#ff9ab0');
          this.audio.warn();
        }
      }
      if (t.type === 'slash' && active) {
        t.dead = true;
        this.scoreboard.score += 22;
        this.scene.ninjaPulse = 1;
        this.scene.shieldAura.material.opacity = 1;
        this._burstAt(t.mesh.position, '#8fe0ff', '屏障展开', '#e6fbff');
        this.audio.star();
        this.scene.triggerActionBurst('slash', null);
      }
    }
    if (this.scene.ninjaPulse > 0) this.scene.ninjaPulse *= 0.9;
  }

  _ninjaDodge(t) {
    const lean = this._leanValue(this.frame || {});
    if (t.side === 'left') return lean > 0.25;
    if (t.side === 'right') return lean < -0.25;
    return Math.abs(lean) > 0.32;
  }

  _ninjaOpenShield() {
    return this.detector.isActive('armsOpen', this.frame);
  }

  _onStarComplete(t) {
    const r = this.scoreboard.starCompleted(t.action, 45);
    const s = this.scene.project(t.mesh.position);
    for (let i = 0; i < 16; i++) this.particles.push(new Particle(s.x, s.y, i % 2 ? '#ffe08a' : '#fff3c4'));
    this.floats.push(new FloatText(s.x, s.y, `✨ +${r.gained}`, '#fff0b3'));
    this._popup('Perfect!', '#ffd866');
    this.audio.star();

    // 触发3D动作爆发特效
    this.scene.triggerActionBurst(t.action, s);
  }

  _popup(text, color) {
    this.popups.push({ text, color, age: 0, life: 0.95 });
  }

  _burstAt(vec3, color, text, textColor) {
    const s = this.scene.project(vec3);
    for (let i = 0; i < 10; i++) this.particles.push(new Particle(s.x, s.y, color));
    if (text) this.floats.push(new FloatText(s.x, s.y, text, textColor || '#fff'));
  }

  _finish() {
    this.running = false;
    this.paused = false;
    this._loopGeneration += 1;
    this.onPauseChange?.(false);
    this.audio.stopAmbient();
    this.audio?.stopEngine?.();
    this.audio.finish();
    this.scene.clearType('star');
    if (this.modeTheme === 'fantasy' && this.runner) {
      this.scene.setFantasyRunnerState?.({ ...this.runner.snapshot(), speed: 0, celebrating: true });
    }
    const report = this.modeTheme === 'city' ? this._buildCityReport() : this.modeTheme === 'ninja' ? this._buildNinjaReport() : this.modeTheme === 'fantasy' ? this._buildFantasyRunnerReport() : this.scoreboard.buildReport(this.totalSeconds);
    if (this.onFinish) this.onFinish(report);
    this._idleRender();
  }

  _buildFantasyRunnerReport() {
    const runner = this.runner || {};
    const distance = Math.round(runner.distance || 0);
    const coins = runner.coins || 0;
    const collisions = runner.collisions || 0;
    const survival = Math.max(0, 100 - collisions * 8);
    return {
      title: '遗迹奔逃：石像追猎',
      subtitle: '三轨追逐跑酷表现',
      theme: 'fantasy',
      badge: '遗迹奔逃成绩单',
      score: runner.score || 0,
      durationSec: this.totalSeconds,
      totalActions: coins + (runner.laneSwitches || 0),
      counts: { cloud: 0, star: 0, chime: coins, bubble: 0 },
      maxCombo: runner.bestCombo || 0,
      darkHits: collisions,
      metrics: [
        { label: '奔跑距离', value: `${distance}m`, pct: Math.min(100, distance / 3) },
        { label: '金币收集', value: `${coins}`, pct: Math.min(100, coins * 4) },
        { label: '跑道切换', value: `${runner.laneSwitches || 0}`, pct: Math.min(100, (runner.laneSwitches || 0) * 5) },
        { label: '完美闪避', value: `${runner.perfectDodges || 0}`, pct: Math.min(100, (runner.perfectDodges || 0) * 7) },
      ],
      advice: [
        `最高保持 ${runner.bestCombo || 0} 连击，连续成功会提高得分倍率。`,
        collisions > 0 ? `本局发生 ${collisions} 次撞击，观察金币路线可以更早判断安全通道。` : '本局保持无碰撞，路线判断很稳定。',
        runner.closeCalls > 0 ? '守卫曾追到近处，下次尽量避免连续失误。' : '你始终与守卫保持了安全距离。',
      ],
    };
  }

  setWeather(mode = 'dynamic') {
    if (this.modeTheme !== 'city') return null;
    this.weatherMode = mode;
    this.weatherState = this.racingWeather?.setMode?.(mode) || this.weatherState;
    this.scene.setRacingWeather?.(this.weatherState);
    return this.weatherState;
  }

  _buildFantasyReport() {
    if (this._mlDirector) return this._mlDirector.buildReport();
    // 旧奇幻关卡回退路径（不应再触发）
    return { title: '奇幻闯关：镜像湖', subtitle: '镜湖修复表现', theme: 'fantasy',
      badge: '镜湖修复者', score: 0, durationSec: this.totalSeconds, metrics: [], advice: [] };
  }

  _buildNinjaReport() {
    const blocks = Math.round((this.ninja?.avgReaction || 0) * 100 + (this.ninja?.shield || 0) * 20);
    const dodgeScore = Math.round((this.ninja?.progress || 0) * 40 + (this.ninja?.combo || 0) * 4);
    const shieldRate = Math.min(100, Math.round((this.ninja?.shield || 0) * 100));
    const evadeRate = Math.min(100, Math.round((this.ninja?.avgReaction || 0) * 100));
    const hitRate = Math.min(100, Math.round((this.scoreboard.darkHits / Math.max(1, this.ninja?.progress || 1)) * 10));
    return {
      title: '忍者对决',
      subtitle: '道场对战成绩单',
      theme: 'ninja',
      badge: '武道成绩单',
      score: this.scoreboard.score,
      durationSec: this.totalSeconds,
      totalActions: this.scoreboard.totalActions || 0,
      counts: { cloud: 0, star: 0, chime: 0, bubble: 0 },
      maxCombo: this.scoreboard.combo || 0,
      darkHits: this.scoreboard.darkHits || 0,
      metrics: [
        { label: '格挡判定', value: `${blocks}`, pct: Math.min(100, blocks) },
        { label: '闪避反馈', value: `${dodgeScore}`, pct: Math.min(100, dodgeScore) },
        { label: '护盾稳定', value: `${shieldRate}%`, pct: shieldRate },
        { label: '躲闪反应', value: `${evadeRate}%`, pct: evadeRate },
        { label: '受击控制', value: `${Math.max(0, 100 - hitRate)}%`, pct: Math.max(0, 100 - hitRate) },
      ],
      advice: [
        `本次完成 ${this.scoreboard.darkHits || 0} 次有效受击，继续保持格挡节奏。`,
        `护盾稳定度 ${shieldRate}% ，双手打开更容易形成结界。`,
        '保持侧身与抬手配合，能同时完成闪避与防御。',
      ],
    };
  }

  _buildCityReport() {
    const avg = this.city.avgSpeed || this.city.speed || 0;
    const top = this.city.highestSpeed || avg;
    const avgKmh = avg * 3.6;
    const topKmh = top * 3.6;
    const position = Math.max(1, this.city.position || 1);
    const totalCars = Math.max(position, this.city.totalCars || 1);
    const collisionRate = Math.min(100, Math.round((this.city.collisions / Math.max(1, this.city.distance / 30)) * 100));
    const energyRate = Math.min(100, Math.round((this.city.collectedEnergy / Math.max(1, this.city.distance / 18)) * 100));
    const laneEff = Math.min(100, Math.round((this.city.laneSwitches / Math.max(1, this.city.distance / 24)) * 100));
    const bodyDifficulty = this.bodyDifficulty;
    const sceneProfile = this.racingSceneProfile || getRacingSceneProfile(this.racingSceneMode);
    const bodyLevelPct = bodyDifficulty?.level === 'super-hard'
      ? 100 : bodyDifficulty?.level === 'hard' ? 67 : 33;
    const bodyMetrics = bodyDifficulty ? [
      { label: 'AI 体感难度', value: bodyDifficulty.label, pct: bodyLevelPct },
      { label: '进阶动作奖励', value: `${this.city.bodyActionBonuses || 0} 次`, pct: Math.min(100, (this.city.bodyActionBonuses || 0) * 20) },
    ] : [];
    return {
      title: globalThis.island?.launch?.gameId === 'racing' ? '海边赛车道' : '城市赛车',
      subtitle: '本次赛道表现报告',
      theme: 'city',
      badge: '赛道成绩单',
      score: this.scoreboard.score,
      durationSec: this.elapsed,
      totalActions: this.city.laneSwitches + this.city.collectedEnergy + (this.city.bodyActionBonuses || 0),
      counts: { cloud: 0, star: 0, chime: 0, bubble: 0 },
      maxCombo: this.city.combo || 0,
      darkHits: this.city.collisions,
      metrics: [
        { label: '赛道模式', value: sceneProfile.label, pct: sceneProfile.circuit ? 100 : 50 },
        ...(sceneProfile.competition ? [
          { label: '比赛名次', value: `P${position} / ${totalCars}`, pct: Math.max(10, (totalCars - position + 1) / totalCars * 100) },
          { label: '完整赛道', value: `${Math.max(0, this.city.lap)} 圈`, pct: Math.min(100, (this.city.lapProgress || 0) * 100) },
        ] : [
          { label: '直道里程', value: `${Math.round(this.city.distance || 0)} m`, pct: Math.min(100, this.elapsed / Math.max(1, this.totalSeconds) * 100) },
        ]),
        { label: '平均速度', value: `${avgKmh.toFixed(0)} km/h`, pct: Math.min(100, avgKmh / 220 * 100) },
        { label: '最高速度', value: `${topKmh.toFixed(0)} km/h`, pct: Math.min(100, topKmh / 220 * 100) },
        { label: '碰撞率', value: `${collisionRate}%`, pct: Math.max(0, 100 - collisionRate) },
        { label: '赛车线奖励', value: `${energyRate}%`, pct: energyRate },
        { label: '线路变换效率', value: `${laneEff}%`, pct: laneEff },
        ...bodyMetrics,
      ],
      advice: [
        sceneProfile.competition
          ? (position === 1 ? '你以第一名完成了本次竞速。' : `本次暂列第 ${position} 名，保持油门并选择内线可继续追赶。`)
          : '已完成基础模式经典直道训练，本模式不加入 AI 对手。',
        sceneProfile.circuit
          ? (this.city.lap >= 1 ? '已完整跑通 Eclipse Circuit V5 全部路段。' : `本次完成赛道 ${Math.round((this.city.lapProgress || 0) * 100)}%。`)
          : `本次在经典直道完成 ${Math.round(this.city.distance || 0)} 米。`,
        `本次平均速度 ${avgKmh.toFixed(0)} km/h，保持自动巡航，踏步可用于额外提速。`,
        `完成了 ${this.city.laneSwitches} 次赛车线变化，转向控制稳定。`,
        this.city.collisions > 0 ? '下次注意提前观察对手车辆与维修区障碍。' : '很棒，赛道行驶很稳定。',
        ...(bodyDifficulty ? [
          `AI 最终使用${bodyDifficulty.label}档；复杂动作只提供额外奖励，未替代基础驾驶操作。`,
        ] : []),
      ],
      bodyDifficulty: bodyDifficulty ? {
        level: bodyDifficulty.level,
        label: bodyDifficulty.label,
        bonusCount: this.city.bodyActionBonuses || 0,
        changeReason: bodyDifficulty.changeReason,
      } : null,
      racingSceneMode: sceneProfile.id,
    };
  }

  // ---------------- 渲染 ----------------
  _render() {
    this.scene.render();

    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);

    // 星星进度环
    for (const t of this.scene.targets) {
      if (t.type !== 'star' || t.lit) continue;
      const s = this.scene.project(t.mesh.position);
      if (s.behind) continue;
      const r = 52;
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.lineWidth = 8; ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#ffd866';
      ctx.beginPath(); ctx.arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * t.progress); ctx.stroke();
      ctx.restore();
    }

    for (const p of this.particles) p.draw(ctx);
    for (const f of this.floats) {
      if (this.scene.islandArt && f.text === '+能量') {
        this.scene.islandArt.lettering(ctx, f.text, f.x, f.y, 1 - f.age / f.life);
      } else f.draw(ctx);
    }

    if (this.modeTheme === 'ninja') this._drawGauge();
    this._drawPopups();
    this._drawHUD();

    if (this.damageFlash > 0) {
      ctx.save();
      const shake = this.damageShake * 10;
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
      ctx.fillStyle = `rgba(255,255,255,${this.damageFlash * 0.22})`;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = `rgba(255,80,100,${this.damageFlash * 0.12})`;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    const gestureMissing = this.controlMode === 'gesture' && this.currentControls?.tracking !== true;
    const poseMissing = !['keyboard', 'gesture'].includes(this.controlMode)
      && (!this.frame || !this.frame.detected || !this.world);
    if (gestureMissing || poseMissing) this._drawNoPoseHint();
    else this._drawPhaseBanner();
    if (this.modeTheme === 'city' && this.raceStartSequence?.visible) this._drawRacingCountdown();
  }

  _drawHUD() {
    if (this.modeTheme === 'city') return this._drawCityHUD();
    if (this.modeTheme === 'fantasy') return this._drawRunnerHUD();
    const ctx = this.ctx;
    const phase = PHASES[this.phaseIndex];
    const remain = Math.max(0, Math.ceil(this.totalSeconds - this.elapsed));
    const mm = String(Math.floor(remain / 60)).padStart(1, '0');
    const ss = String(remain % 60).padStart(2, '0');

    ctx.save();
    ctx.fillStyle = 'rgba(30,36,60,0.42)';
    roundRect(ctx, 24, 20, W - 48, 64, 22);
    ctx.fill();

    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'middle';
    ctx.font = '700 30px "PingFang SC", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`分数 ${this.scoreboard.score}`, 44, 53);

    ctx.textAlign = 'center';
    ctx.font = '600 24px "PingFang SC", system-ui, sans-serif';
    ctx.fillStyle = phase.color;
    ctx.fillText(`${phase.name}`, W / 2, 53);

    ctx.textAlign = 'right';
    ctx.fillStyle = remain <= 3 ? '#ff9eb5' : '#fff';
    ctx.font = '700 30px "PingFang SC", system-ui, sans-serif';
    ctx.fillText(`⏱ ${mm}:${ss}`, W - 44, 53);

    if (this.scoreboard.combo > 1) {
      ctx.textAlign = 'center';
      ctx.font = '800 26px "PingFang SC", system-ui, sans-serif';
      ctx.fillStyle = '#ffd866';
      ctx.fillText(`连击 ×${this.scoreboard.combo}`, W / 2, 108);
    }

    let hint = phase.hint;
    const star = this.scene.targets.find((t) => t.type === 'star' && !t.lit);
    if (this.phaseIndex === 1 && star) hint = '⭐ ' + star.prompt;
    ctx.textAlign = 'center';
    ctx.font = '600 26px "PingFang SC", system-ui, sans-serif';
    const bw = Math.max(360, ctx.measureText(hint).width + 60);
    ctx.fillStyle = 'rgba(30,36,60,0.46)';
    roundRect(ctx, (W - bw) / 2, H - 86, bw, 56, 20);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(hint, W / 2, H - 58);
    ctx.restore();
  }

  _drawRunnerHUD() {
    const ctx = this.ctx;
    const runner = this.runner;
    if (!runner) return;
    const remain = Math.max(0, Math.ceil(this.totalSeconds - this.elapsed));
    const speed = (runner.speed || 0).toFixed(1);
    const distance = Math.round(runner.distance || 0);
    const coins = runner.coins || 0;
    const danger = Math.max(0, Math.min(1, runner.danger || 0));
    if (window.innerHeight > window.innerWidth) {
      this._drawRunnerHUDPortrait({ remain, speed, distance, coins, danger });
      return;
    }
    ctx.save();
    ctx.textBaseline = 'middle';
    const topFade = ctx.createLinearGradient(0, 0, 0, 132);
    topFade.addColorStop(0, 'rgba(8, 14, 12, 0.92)');
    topFade.addColorStop(0.62, 'rgba(8, 14, 12, 0.58)');
    topFade.addColorStop(1, 'rgba(8, 14, 12, 0)');
    ctx.fillStyle = topFade;
    ctx.fillRect(0, 0, W, 132);

    ctx.textAlign = 'left';
    ctx.font = '700 13px "Microsoft YaHei", sans-serif';
    ctx.fillStyle = '#edb84e';
    ctx.fillText('遗迹奔逃', 34, 24);
    ctx.font = '800 30px "Microsoft YaHei", sans-serif';
    ctx.fillStyle = '#fff2cf';
    ctx.fillText(`${distance}m`, 34, 58);
    ctx.font = '600 12px "Microsoft YaHei", sans-serif';
    ctx.fillStyle = '#adbea9';
    ctx.fillText(`得分 ${runner.score || 0}`, 35, 84);

    ctx.textAlign = 'center';
    ctx.font = '800 27px "Microsoft YaHei", sans-serif';
    ctx.fillStyle = '#ffd56d';
    ctx.fillText(`◆ ${coins}`, W / 2, 42);
    ctx.font = '700 14px "Microsoft YaHei", sans-serif';
    ctx.fillStyle = runner.multiplier > 1 ? '#ffbf54' : '#b8c4ad';
    ctx.fillText(`连击 ${runner.combo || 0} · x${runner.multiplier || 1}`, W / 2, 70);

    ctx.textAlign = 'right';
    ctx.font = '800 28px "Microsoft YaHei", sans-serif';
    ctx.fillStyle = remain <= 10 ? '#ff9a72' : '#fff2cf';
    ctx.fillText(`${String(Math.floor(remain / 60))}:${String(remain % 60).padStart(2, '0')}`, W - 34, 46);
    ctx.font = '600 12px "Microsoft YaHei", sans-serif';
    ctx.fillStyle = '#adbea9';
    ctx.fillText(`速度 ${speed}`, W - 35, 76);

    this._drawRunnerDangerBar(W / 2 - 135, 92, 270, danger);
    this._drawRunnerLaneIndicator(W / 2, H - 32, 62);
    if (this._runnerHint && this._runnerHintTimer > 0) {
      ctx.textAlign = 'center';
      ctx.font = '700 17px "Microsoft YaHei", sans-serif';
      const hintWidth = Math.min(360, ctx.measureText(this._runnerHint).width + 46);
      ctx.fillStyle = 'rgba(9, 17, 14, 0.7)';
      roundRect(ctx, W / 2 - hintWidth / 2, H - 82, hintWidth, 38, 6); ctx.fill();
      ctx.fillStyle = '#fff0c8';
      ctx.fillText(this._runnerHint, W / 2, H - 63);
    }
    ctx.restore();
  }

  _drawRunnerDangerBar(x, y, width, danger) {
    const ctx = this.ctx;
    ctx.textAlign = 'left';
    ctx.font = '600 11px "Microsoft YaHei", sans-serif';
    ctx.fillStyle = danger > 0.7 ? '#ffad83' : '#d5dac4';
    ctx.fillText('守卫逼近', x, y - 8);
    ctx.fillStyle = 'rgba(5, 11, 9, 0.72)';
    roundRect(ctx, x, y, width, 8, 4); ctx.fill();
    if (danger > 0.015) {
      ctx.fillStyle = danger > 0.7 ? '#d9563f' : danger > 0.4 ? '#d9913c' : '#6f9f67';
      roundRect(ctx, x, y, Math.max(8, width * danger), 8, 4); ctx.fill();
    }
  }

  _drawRunnerLaneIndicator(center, y, gap) {
    const ctx = this.ctx;
    ctx.strokeStyle = 'rgba(231, 225, 193, 0.28)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(center - gap, y); ctx.lineTo(center + gap, y); ctx.stroke();
    [-1, 0, 1].forEach((offset, index) => {
      ctx.beginPath();
      ctx.arc(center + offset * gap, y, index === this.runner?.lane ? 8 : 4, 0, Math.PI * 2);
      ctx.fillStyle = index === this.runner?.lane ? '#edb84e' : '#829083';
      ctx.fill();
    });
  }

  _drawRunnerHUDPortrait({ remain, speed, distance, coins, danger }) {
    const ctx = this.ctx;
    const center = W / 2;
    ctx.save();
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    const topFade = ctx.createLinearGradient(0, 0, 0, 132);
    topFade.addColorStop(0, 'rgba(8, 14, 12, 0.94)');
    topFade.addColorStop(0.72, 'rgba(8, 14, 12, 0.58)');
    topFade.addColorStop(1, 'rgba(8, 14, 12, 0)');
    ctx.fillStyle = topFade;
    ctx.fillRect(0, 0, W, 132);
    ctx.fillStyle = '#edb84e';
    ctx.font = '700 12px "Microsoft YaHei", sans-serif';
    ctx.fillText('遗迹奔逃', center, 18);
    ctx.font = '800 23px "Microsoft YaHei", sans-serif';
    ctx.fillStyle = '#fff2cf';
    ctx.fillText(`${distance}m`, center - 112, 49);
    ctx.fillStyle = '#ffd56d';
    ctx.fillText(`◆ ${coins}`, center, 49);
    ctx.fillStyle = remain <= 10 ? '#ff9a72' : '#fff2cf';
    ctx.fillText(`${String(Math.floor(remain / 60))}:${String(remain % 60).padStart(2, '0')}`, center + 112, 49);
    ctx.font = '600 11px "Microsoft YaHei", sans-serif';
    ctx.fillStyle = '#b8c4ad';
    ctx.fillText(`得分 ${this.runner?.score || 0}`, center - 112, 72);
    ctx.fillText(`x${this.runner?.multiplier || 1}`, center, 72);
    ctx.fillText(`速度 ${speed}`, center + 112, 72);
    this._drawRunnerDangerBar(center - 125, 97, 250, danger);
    this._drawRunnerLaneIndicator(center, H - 31, 46);
    if (this._runnerHint && this._runnerHintTimer > 0) {
      ctx.font = '700 14px "Microsoft YaHei", sans-serif';
      ctx.fillStyle = 'rgba(9, 17, 14, 0.74)';
      roundRect(ctx, center - 130, H - 79, 260, 36, 6); ctx.fill();
      ctx.fillStyle = '#fff0c8';
      ctx.fillText(this._runnerHint, center, H - 61, 232);
    }
    ctx.restore();
  }

  _drawFantasyHUD() {
    const ctx = this.ctx;
    if (!this._mlDirector) return;

    const dir = this._mlDirector;
    const info = dir.stageInfo();
    const prompt = dir.currentPrompt();
    const remain = Math.max(0, Math.ceil(this.totalSeconds - this.elapsed));
    const mm = String(Math.floor(remain / 60)).padStart(1, '0');
    const ss = String(remain % 60).padStart(2, '0');
    const stageNames = ['风之回廊', '藤蔓庭院', '错位镜桥', '回声石阵', '湖心守护'];
    const routeStart = 350;
    const routeEnd = W - 320;
    const routeY = 43;
    const routeStep = (routeEnd - routeStart) / (stageNames.length - 1);
    const completed = Math.max(dir.score?.stagesDone ?? 0, info.index);

    if (window.innerHeight > window.innerWidth) {
      this._drawFantasyHUDPortrait({ info, promptText: prompt || info.hint, remain, mm, ss, completed });
      return;
    }

    ctx.save();
    ctx.textBaseline = 'middle';

    // 顶部章节导航保持通透，让路线和远景仍是主角。
    ctx.fillStyle = 'rgba(8, 39, 42, 0.74)';
    ctx.fillRect(0, 0, W, 94);
    ctx.fillStyle = 'rgba(242, 198, 109, 0.52)';
    ctx.fillRect(0, 93, W, 1);

    ctx.font = '700 13px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = '#F2C66D';
    ctx.textAlign = 'left';
    ctx.fillText('镜 像 湖', 42, 31);
    ctx.font = '700 24px "STSong", "Songti SC", "SimSun", serif';
    ctx.fillStyle = '#F4F0DE';
    ctx.fillText(info.label, 42, 60);

    ctx.strokeStyle = 'rgba(191, 236, 234, 0.28)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(routeStart, routeY);
    ctx.lineTo(routeEnd, routeY);
    ctx.stroke();
    if (info.index > 0) {
      ctx.strokeStyle = 'rgba(229, 143, 135, 0.9)';
      ctx.beginPath();
      ctx.moveTo(routeStart, routeY);
      ctx.lineTo(routeStart + routeStep * Math.min(info.index, 4), routeY);
      ctx.stroke();
    }

    stageNames.forEach((name, index) => {
      const x = routeStart + routeStep * index;
      const isDone = index < completed;
      const isCurrent = index === info.index;
      ctx.beginPath();
      ctx.arc(x, routeY, isCurrent ? 7 : 5, 0, Math.PI * 2);
      ctx.fillStyle = isDone ? '#E58F87' : isCurrent ? '#F2C66D' : '#6D9692';
      ctx.fill();
      if (isCurrent) {
        ctx.beginPath();
        ctx.arc(x, routeY, 12, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(242, 198, 109, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.font = `${isCurrent ? '700' : '500'} 12px "PingFang SC", "Microsoft YaHei", sans-serif`;
      ctx.fillStyle = isCurrent ? '#FFF5D8' : isDone ? '#F2B2A8' : '#A9C7C2';
      ctx.textAlign = 'center';
      ctx.fillText(name, x, 70);
    });

    ctx.font = '600 11px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = 'rgba(191, 236, 234, 0.78)';
    ctx.textAlign = 'right';
    ctx.fillText('余 韵', W - 44, 28);
    ctx.font = '700 24px "STSong", "Songti SC", "SimSun", serif';
    ctx.fillStyle = remain <= 5 ? '#F08C78' : '#F4F0DE';
    ctx.fillText(`${mm}:${ss}`, W - 42, 57);

    const promptText = prompt || info.hint;
    ctx.fillStyle = 'rgba(8, 39, 42, 0.78)';
    ctx.fillRect(0, H - 92, W, 92);
    ctx.fillStyle = 'rgba(242, 198, 109, 0.48)';
    ctx.fillRect(0, H - 92, W, 1);
    ctx.font = '600 11px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = '#F2C66D';
    ctx.textAlign = 'center';
    ctx.fillText(`第 ${info.index + 1} 段 · 当前回响`, W / 2, H - 66);
    ctx.font = '700 25px "STSong", "Songti SC", "SimSun", serif';
    ctx.fillStyle = '#FFF8E9';
    ctx.fillText(promptText, W / 2, H - 35, W - 180);

    ctx.strokeStyle = 'rgba(242, 198, 109, 0.52)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(94, H - 35);
    ctx.lineTo(Math.max(110, W / 2 - 390), H - 35);
    ctx.moveTo(Math.min(W - 110, W / 2 + 390), H - 35);
    ctx.lineTo(W - 94, H - 35);
    ctx.stroke();

    if (this._mlAgentHint && this._mlHintTimer > 0) {
      const alpha = Math.min(1, this._mlHintTimer / 1.2);
      ctx.globalAlpha = alpha;
      ctx.font = '600 16px "PingFang SC", "Microsoft YaHei", sans-serif';
      const hintWidth = Math.min(W - 180, ctx.measureText(this._mlAgentHint).width + 48);
      ctx.fillStyle = 'rgba(12, 61, 62, 0.86)';
      roundRect(ctx, (W - hintWidth) / 2, H - 145, hintWidth, 38, 8);
      ctx.fill();
      ctx.fillStyle = '#BFECEA';
      ctx.fillText(this._mlAgentHint, W / 2, H - 126, hintWidth - 28);
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }

  _drawFantasyHUDPortrait({ info, promptText, remain, mm, ss, completed }) {
    const ctx = this.ctx;
    const center = W / 2;
    const shortNames = ['风', '藤', '桥', '石', '湖'];

    ctx.save();
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(8, 39, 42, 0.78)';
    ctx.fillRect(0, 0, W, 124);
    ctx.fillStyle = 'rgba(242, 198, 109, 0.52)';
    ctx.fillRect(0, 123, W, 1);

    ctx.font = '700 13px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = '#F2C66D';
    ctx.fillText('镜 像 湖', center - 68, 24);
    ctx.font = '700 19px "STSong", "Songti SC", "SimSun", serif';
    ctx.fillStyle = '#F4F0DE';
    ctx.fillText(info.label, center - 48, 51, 180);
    ctx.font = '700 18px "STSong", "Songti SC", "SimSun", serif';
    ctx.fillStyle = remain <= 5 ? '#F08C78' : '#F4F0DE';
    ctx.fillText(`${mm}:${ss}`, center + 104, 38);

    const start = center - 126;
    const step = 63;
    ctx.strokeStyle = 'rgba(191, 236, 234, 0.3)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(start, 87);
    ctx.lineTo(start + step * 4, 87);
    ctx.stroke();
    if (info.index > 0) {
      ctx.strokeStyle = 'rgba(229, 143, 135, 0.9)';
      ctx.beginPath();
      ctx.moveTo(start, 87);
      ctx.lineTo(start + step * Math.min(info.index, 4), 87);
      ctx.stroke();
    }
    shortNames.forEach((name, index) => {
      const x = start + step * index;
      const done = index < completed;
      const current = index === info.index;
      ctx.beginPath();
      ctx.arc(x, 87, current ? 7 : 5, 0, Math.PI * 2);
      ctx.fillStyle = done ? '#E58F87' : current ? '#F2C66D' : '#6D9692';
      ctx.fill();
      ctx.font = `${current ? '700' : '500'} 11px "PingFang SC", "Microsoft YaHei", sans-serif`;
      ctx.fillStyle = current ? '#FFF5D8' : done ? '#F2B2A8' : '#A9C7C2';
      ctx.fillText(name, x, 108);
    });

    ctx.fillStyle = 'rgba(8, 39, 42, 0.82)';
    ctx.fillRect(0, H - 118, W, 118);
    ctx.fillStyle = 'rgba(242, 198, 109, 0.48)';
    ctx.fillRect(0, H - 118, W, 1);
    ctx.font = '600 11px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = '#F2C66D';
    ctx.fillText(`第 ${info.index + 1} 段 · 当前回响`, center, H - 86);
    ctx.font = '700 21px "STSong", "Songti SC", "SimSun", serif';
    ctx.fillStyle = '#FFF8E9';
    ctx.fillText(promptText, center, H - 47, 300);

    if (this._mlAgentHint && this._mlHintTimer > 0) {
      const alpha = Math.min(1, this._mlHintTimer / 1.2);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = 'rgba(12, 61, 62, 0.9)';
      roundRect(ctx, center - 150, H - 174, 300, 38, 8);
      ctx.fill();
      ctx.font = '600 13px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillStyle = '#BFECEA';
      ctx.fillText(this._mlAgentHint, center, H - 155, 272);
    }
    ctx.restore();
  }

  _drawCityHUD() {
    const ctx = this.ctx;
    const lineNames = ['左侧线路', '赛道中线', '右侧线路'];
    const lineName = lineNames[this.city?.lane ?? 1];
    const speed = Math.round(Math.max(0, this.city?.forwardPace ?? 0) * 3.6);
    const energy = Math.round(this.city?.energy ?? 0);
    const lapSeconds = Math.max(0, Math.floor(this.elapsed));
    const position = Math.max(1, this.city?.position || 1);
    const totalCars = Math.max(position, this.city?.totalCars || 1);
    const sceneProfile = this.racingSceneProfile || getRacingSceneProfile(this.racingSceneMode);
    const progress = sceneProfile.finishByLap
      ? Math.min(1, this.city.lapProgress ?? (this.city.distance / RACING_TRACK_LENGTH))
      : Math.min(1, this.elapsed / Math.max(1, this.totalSeconds));
    const distance = sceneProfile.finishByLap
      ? Math.min(Math.round(this.city.distance), Math.round(RACING_TRACK_LENGTH))
      : Math.max(0, Math.round(this.city.distance));
    const weatherLabel = this.weatherState?.label || '晴夜';

    ctx.save();
    ctx.textBaseline = 'middle';

    const palmState = this.controlMode === 'gesture'
      ? [
        ({ open: '张手加速', fist: '握拳刹车', transition: '手势确认中', none: '等待手掌' }[
          this.currentControls?.gesture || 'none'
        ] || '等待手掌'),
        ({ left: '左转', right: '右转' }[this.currentControls?.steeringDirection]),
      ].filter(Boolean).join(' · ')
      : null;
    if (this.scene.islandArt) {
      this.scene.islandArt.hud(this, {
        speed, progress, energy, lineName, sceneProfile, position, totalCars, lapSeconds, distance, palmState,
      });
    } else {
      this._drawOriginalCityGauges({
        speed, progress, energy, lineName, sceneProfile, position, totalCars, lapSeconds, distance, palmState, weatherLabel,
      });
    }

    // Only show guidance when it can be acted on. Neutral driving stays clean.
    const direction = Math.abs(this.city.steer || 0) > 0.14
      ? (this.city.steer < 0 ? '← 目标线路向左' : '目标线路向右 →') : null;
    const onboarding = this.elapsed < 9
      ? (this.controlMode === 'keyboard'
        ? '自动巡航已开启 · A/D 选择线路 · W 加速 · S 刹车 · Space 冲刺'
        : this.controlMode === 'gesture'
          ? 'Palm Racer · 张手加速 · 左右移动换道 · 同方向可连续换道 · 握拳刹车'
          : '自动巡航已开启 · 轻轻侧倾选择线路 · 双手上举冲刺')
      : null;
    const actionPrompt = this.controlMode !== 'keyboard'
      && this.bodyDifficulty?.actionWindowActive
      && this.bodyDifficulty?.level !== 'simple'
      ? `${this.bodyDifficulty.label}奖励窗口 · ${this.bodyDifficulty.prompt}` : null;
    const sharedPrompt = this.city.sharedControl?.safetyActive
      ? `AI 共享控制 · 预测到${this.city.sharedControl.risk.cause === 'edge' ? '赛道边界' : '前方碰撞'}风险，正在柔和修正路线`
      : null;
    const predictedIntent = this.city.racingPrediction?.intent;
    const predictionPrompt = ['prepare', 'weak'].includes(this.city.racingPrediction?.execution)
      && ['left', 'right'].includes(predictedIntent)
      ? `动作趋势已识别 · ${predictedIntent === 'left' ? '准备左侧路线' : '准备右侧路线'}`
      : null;
    const prompt = sharedPrompt || actionPrompt || predictionPrompt || direction || onboarding;
    if (prompt) {
      ctx.font = '700 13px "PingFang SC", system-ui';
      const promptW = Math.min(W - 420, Math.max(230, ctx.measureText(prompt).width + 40));
      const promptX = W / 2 - promptW / 2;
      const promptY = this.scene.islandArt ? H - 104 : H - 72;
      ctx.fillStyle = 'rgba(18, 28, 62, 0.9)';
      roundRect(ctx, promptX, promptY, promptW, 34, 17);
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillStyle = actionPrompt
        ? (this.bodyDifficulty.profile?.color || '#78e1b5') : '#dff8ff';
      ctx.fillText(prompt, W / 2, promptY + 17);
    }
    ctx.restore();
  }

  _drawOriginalCityGauges({
    speed, progress, energy, lineName, sceneProfile, position, totalCars, lapSeconds, distance, palmState, weatherLabel,
  }) {
    const ctx = this.ctx;
    // Position and lap: compact corner card, leaving the road visible.
    ctx.fillStyle = 'rgba(18, 28, 62, 0.9)';
    roundRect(ctx, 20, 18, 218, 66, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(106, 215, 244, 0.62)';
    ctx.lineWidth = 1.5;
    roundRect(ctx, 20, 18, 218, 66, 16);
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f4f7ff';
    ctx.font = '900 27px "PingFang SC", system-ui';
    ctx.fillText(sceneProfile.competition ? `P${position}/${totalCars}` : sceneProfile.label, 36, 43);
    ctx.fillStyle = '#6ad7f4';
    ctx.font = '650 13px "PingFang SC", system-ui';
    ctx.fillText(sceneProfile.finishByLap
      ? `第 1 圈 · ${distance} / ${Math.round(RACING_TRACK_LENGTH)} m`
      : `经典直道 · ${distance} m`, 36, 67);

    // Track status is a thin ribbon instead of a full-width panel.
    const statusText = palmState
      ? `${lineName} · ${palmState} · ${weatherLabel}`
      : `${lineName} · ${weatherLabel}`;
    ctx.font = '700 13px "PingFang SC", system-ui';
    const statusW = Math.max(190, ctx.measureText(statusText).width + 38);
    ctx.fillStyle = 'rgba(18, 28, 62, 0.82)';
    roundRect(ctx, W / 2 - statusW / 2, 18, statusW, 34, 17);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#dff8ff';
    ctx.fillText(statusText, W / 2, 35);

    // Timer stays clear of the DOM weather/pause controls.
    const timerX = Math.max(18, W - 344);
    ctx.fillStyle = 'rgba(18, 28, 62, 0.9)';
    roundRect(ctx, timerX, 18, 110, 54, 15);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = '850 25px "PingFang SC", system-ui';
    ctx.fillText(`${Math.floor(lapSeconds / 60)}:${String(lapSeconds % 60).padStart(2, '0')}`, timerX + 55, 39);
    ctx.fillStyle = '#78e1b5';
    ctx.font = '650 11px "PingFang SC", system-ui';
    ctx.save();
    ctx.translate(timerX - W + 216, 0);
    ctx.fillText(`⚡ ${energy}%`, W - 161, 60);

    ctx.restore();
    if (sceneProfile.circuit) this._drawRacingMiniMap();

    // Speed/gear: compact lower-right cluster, kept clear of the discomfort button.
    const powertrain = this.city.powertrain || {};
    const speedBoxY = H - 172;
    ctx.fillStyle = 'rgba(18, 28, 62, 0.92)';
    roundRect(ctx, W - 196, speedBoxY, 168, 92, 20);
    ctx.fill();
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 36px "PingFang SC", system-ui';
    ctx.fillText(speed, W - 80, speedBoxY + 37);
    ctx.fillStyle = '#6ad7f4';
    ctx.font = '700 11px "PingFang SC", system-ui';
    ctx.fillText('KM/H', W - 42, speedBoxY + 38);
    ctx.textAlign = 'left';
    ctx.fillStyle = powertrain.shifting ? '#f3c75d' : '#78e1b5';
    ctx.font = '900 22px "PingFang SC", system-ui';
    ctx.fillText(`G${powertrain.gear || 1}`, W - 180, speedBoxY + 37);
    ctx.font = '650 10px "PingFang SC", system-ui';
    ctx.fillStyle = 'rgba(219, 233, 255, 0.72)';
    ctx.fillText(`${Math.round(powertrain.rpm || 900)} RPM`, W - 180, speedBoxY + 69);

    // A thin race progress line replaces the large bottom panel.
    const barX = Math.min(282, Math.max(30, W * 0.2));
    const barY = H - 24;
    const barW = Math.max(120, W - barX - 252);
    ctx.fillStyle = 'rgba(18, 28, 62, 0.76)';
    roundRect(ctx, barX, barY, barW, 8, 4);
    ctx.fill();
    const progressGrad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    progressGrad.addColorStop(0, '#6ad7f4');
    progressGrad.addColorStop(1, '#78e1b5');
    ctx.fillStyle = progressGrad;
    roundRect(ctx, barX, barY, Math.max(8, barW * progress), 8, 4);
    ctx.fill();
  }

  _drawRacingMiniMap() {
    if (!this.racingMiniMap || !this.city) return;
    const ctx = this.ctx;
    const panel = { x: W - 190, y: 92, w: 162, h: 116 };
    const bounds = this.racingMiniMap.bounds;
    const availableW = panel.w - 20;
    const availableH = panel.h - 32;
    const aspect = bounds.width / bounds.height;
    const plotW = Math.min(availableW, availableH * aspect);
    const plotH = plotW / aspect;
    const plotX = panel.x + (panel.w - plotW) / 2;
    const plotY = panel.y + 24 + (availableH - plotH) / 2;
    const pointToCanvas = (point) => ({
      x: plotX + point.u * plotW,
      y: plotY + point.v * plotH,
    });

    ctx.save();
    const paper = this.scene.islandArt?.paper;
    if (paper) {
      ctx.drawImage(paper, panel.x - 14, panel.y - 4, panel.w + 28, panel.h + 10);
    } else {
      ctx.fillStyle = 'rgba(18, 28, 62, 0.92)';
      roundRect(ctx, panel.x, panel.y, panel.w, panel.h, 14);
      ctx.fill();
      ctx.strokeStyle = 'rgba(161, 139, 255, 0.48)';
      ctx.lineWidth = 1.5;
      roundRect(ctx, panel.x, panel.y, panel.w, panel.h, 14);
      ctx.stroke();
    }
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = paper ? '#583529' : '#cfe8ff';
    ctx.font = '700 12px "PingFang SC", system-ui';
    ctx.fillText('赛道', panel.x + (paper ? 18 : 10), panel.y + (paper ? 18 : 14));

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    this.racingMiniMap.points.forEach((point, index) => {
      const screen = pointToCanvas(point);
      if (index === 0) ctx.moveTo(screen.x, screen.y);
      else ctx.lineTo(screen.x, screen.y);
    });
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.72)';
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.strokeStyle = paper ? '#ffda99' : 'rgba(106, 215, 244, 0.72)';
    ctx.lineWidth = 3;
    ctx.stroke();

    const start = pointToCanvas(this.racingMiniMap.points[0]);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(start.x - 3, start.y - 5, 3, 5);
    ctx.fillStyle = '#182338';
    ctx.fillRect(start.x, start.y - 5, 3, 5);
    ctx.fillStyle = '#182338';
    ctx.fillRect(start.x - 3, start.y, 3, 5);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(start.x, start.y, 3, 5);

    for (const rival of this.city.rivals || []) {
      const marker = pointToCanvas(projectRacingMiniMapDistance(this.racingMiniMap, rival.distance));
      const color = Number.isFinite(rival.color)
        ? `#${Math.trunc(rival.color).toString(16).padStart(6, '0')}` : '#ffb45e';
      ctx.beginPath();
      ctx.arc(marker.x, marker.y, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    const player = projectRacingMiniMapDistance(this.racingMiniMap, this.city.trackDistance);
    const ahead = projectRacingMiniMapDistance(this.racingMiniMap, this.city.trackDistance + 4);
    const playerScreen = pointToCanvas(player);
    const aheadScreen = pointToCanvas(ahead);
    const angle = Math.atan2(aheadScreen.y - playerScreen.y, aheadScreen.x - playerScreen.x);
    ctx.save();
    ctx.translate(playerScreen.x, playerScreen.y);
    ctx.rotate(angle);
    ctx.shadowColor = '#6ad7f4';
    ctx.shadowBlur = 9;
    ctx.beginPath();
    ctx.moveTo(8, 0);
    ctx.lineTo(-5, -5);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-5, 5);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#6ad7f4';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
    ctx.restore();
  }

  _drawRacingCountdown() {
    const ctx = this.ctx;
    const sequence = this.raceStartSequence;
    if (!sequence?.visible) return;
    const isGo = sequence.label === 'GO!';
    const stage = Math.min(3, Math.floor(sequence.elapsed) + 1);
    const scale = 1 + Math.sin(Math.min(1, sequence.elapsed % 1) * Math.PI) * 0.06;
    if (this.scene.islandArt) return this.scene.islandArt.countdown(this, stage, isGo, scale);
    ctx.save();
    ctx.fillStyle = 'rgba(2, 7, 16, 0.35)';
    ctx.fillRect(0, 132, W, H - 264);

    ctx.translate(W / 2, H / 2 - 35);
    ctx.scale(scale, scale);
    ctx.shadowColor = isGo ? '#57ffb4' : '#ff365f';
    ctx.shadowBlur = 35;
    ctx.fillStyle = isGo ? 'rgba(26, 255, 150, 0.18)' : 'rgba(255, 40, 80, 0.16)';
    ctx.beginPath();
    ctx.arc(0, 0, 76, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = isGo ? '#57ffb4' : '#ff466b';
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.shadowBlur = 15;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = isGo
      ? '900 52px "Arial Black", "PingFang SC", sans-serif'
      : '900 82px "Arial Black", "PingFang SC", sans-serif';
    ctx.fillText(sequence.label, 0, 2);
    ctx.restore();

    ctx.save();
    ctx.translate(W / 2, H / 2 + 72);
    for (let index = 0; index < 3; index += 1) {
      const lit = isGo || index < stage;
      ctx.beginPath();
      ctx.arc((index - 1) * 34, 0, 10, 0, Math.PI * 2);
      ctx.fillStyle = isGo ? '#57ffb4' : lit ? '#ff466b' : 'rgba(255,255,255,0.16)';
      ctx.fill();
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.font = '700 14px "PingFang SC", system-ui';
    ctx.fillText(sequence.locked ? '车辆已锁定 · 准备出发' : '比赛开始', 0, 34);
    ctx.restore();
  }

  // 右侧能量计（稳定/放松度），样式参考温度计 + 球形指示
  _drawGauge() {
    const ctx = this.ctx;
    const x = W - 70, y0 = 150, y1 = H - 150, h = y1 - y0, w = 18;
    const pct = Math.max(0, Math.min(1, this.gauge));
    ctx.save();
    // 轨道
    ctx.fillStyle = 'rgba(20,26,44,0.4)';
    roundRect(ctx, x - w / 2 - 6, y0 - 10, w + 12, h + 20, 16); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    roundRect(ctx, x - w / 2, y0, w, h, 9); ctx.fill();
    // 填充（自下而上）
    const fillH = h * pct;
    const g = ctx.createLinearGradient(0, y1, 0, y0);
    g.addColorStop(0, '#5ad1a0'); g.addColorStop(0.5, '#ffd45e'); g.addColorStop(1, '#ff7a9c');
    ctx.fillStyle = g;
    roundRect(ctx, x - w / 2, y1 - fillH, w, fillH, 9); ctx.fill();
    // 指示球
    const ky = y1 - fillH;
    ctx.beginPath(); ctx.arc(x, ky, 16, 0, Math.PI * 2);
    ctx.fillStyle = '#fff'; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(60,70,110,0.6)'; ctx.stroke();
    ctx.font = '14px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#2b3350'; ctx.fillText('⚽', x, ky + 1);
    // 标签
    ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.font = '600 16px "PingFang SC", system-ui';
    ctx.fillText('稳', x, y0 - 22);
    ctx.restore();
  }

  _drawPopups() {
    const ctx = this.ctx;
    const racingPopup = this.modeTheme === 'city';
    for (let index = 0; index < this.popups.length; index += 1) {
      const p = this.popups[index];
      const t = p.age / p.life;
      const inS = Math.min(1, p.age / 0.16);
      const scale = (0.6 + 0.4 * inS) * (t > 0.7 ? 1 + (t - 0.7) * 0.5 : 1);
      const alpha = t > 0.7 ? Math.max(0, 1 - (t - 0.7) / 0.3) : 1;
      ctx.save();
      ctx.globalAlpha = alpha;
      const yOffset = racingPopup ? index * 42 : 0;
      ctx.translate(W / 2, H * (racingPopup ? 0.245 : 0.3) + yOffset);
      ctx.scale(scale, scale);
      if (this.scene.islandArt && p.text === '碰撞!') {
        this.scene.islandArt.lettering(ctx, p.text, 0, 0, alpha);
        ctx.restore();
        continue;
      }
      ctx.rotate(-0.05);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `900 ${racingPopup ? 32 : 64}px "PingFang SC", system-ui, sans-serif`;
      ctx.lineWidth = racingPopup ? 6 : 12; ctx.strokeStyle = 'rgba(40,30,60,0.85)';
      ctx.strokeText(p.text, 0, 0);
      ctx.fillStyle = p.color; ctx.fillText(p.text, 0, 0);
      ctx.restore();
    }
  }

  _drawNoPoseHint() {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = 'rgba(18, 28, 62, 0.92)';
    roundRect(ctx, W / 2 - Math.min(310, W / 2 - 36), H - 146, Math.min(620, W - 72), 74, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 149, 120, 0.48)';
    ctx.lineWidth = 1;
    roundRect(ctx, W / 2 - Math.min(310, W / 2 - 36), H - 146, Math.min(620, W - 72), 74, 14);
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 19px "PingFang SC", system-ui, sans-serif';
    ctx.fillText(
      this.controlMode === 'gesture' ? '请将一只手掌完整放入画面' : '请站到摄像头前，露出上半身',
      W / 2,
      H - 120,
    );
    ctx.font = '500 12px "PingFang SC", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillText(
      this.controlMode === 'gesture'
        ? '手掌朝向镜头：张手加速，向左/向右移动换道，同方向再次移动可连续换道，握拳刹车'
        : '光线充足、距离约 1.5～2 米，让全身进入画面更稳',
      W / 2,
      H - 96,
    );
    ctx.restore();
  }

  _drawPhaseBanner() {
    if (this.phaseBanner.time <= 0) return;
    const ctx = this.ctx;
    const a = Math.min(1, this.phaseBanner.time / 0.5);
    if (this.modeTheme === 'city') {
      ctx.save();
      ctx.globalAlpha = a;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(18, 28, 62, 0.92)';
      roundRect(ctx, W / 2 - 220, 126, 440, 58, 14);
      ctx.fill();
      ctx.strokeStyle = 'rgba(106, 215, 244, 0.56)';
      ctx.lineWidth = 1;
      roundRect(ctx, W / 2 - 220, 126, 440, 58, 14);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 18px "PingFang SC", system-ui, sans-serif';
      ctx.fillText(this.phaseBanner.text, W / 2, 149);
      ctx.font = '500 11px "PingFang SC", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(207,232,255,0.88)';
      ctx.fillText(this.phaseBanner.sub, W / 2, 169);
      ctx.restore();
      return;
    }
    ctx.save();
    ctx.globalAlpha = a;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(30,25,55,0.55)';
    roundRect(ctx, W / 2 - 320, H / 2 - 70, 640, 140, 28);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '800 40px "PingFang SC", system-ui, sans-serif';
    ctx.fillText(this.phaseBanner.text, W / 2, H / 2 - 14);
    ctx.font = '500 24px "PingFang SC", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fillText(this.phaseBanner.sub, W / 2, H / 2 + 34);
    ctx.restore();
  }
}
