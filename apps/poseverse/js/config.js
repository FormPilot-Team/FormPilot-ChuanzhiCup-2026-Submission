// 全局配置：关键点索引、关卡、状态、模式、资源清单

export const APP = {
  name: '姿态元境',
  subtitle: 'AI 体感游戏健康智能体',
  description: '让真实动作修复虚拟世界：端侧姿态识别、动态训练编排与确定性安全守护。',
  heroTag: 'PoseVerse Agent · 双模式交互 · 元境持续成长',
};

// MediaPipe Pose 33 关键点中我们用到的索引
export const LM = {
  NOSE: 0,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
};

// 赛车控制输出：跟踪超时与整体置信度阈值。
export const RACING_CONTROL = Object.freeze({
  minConfidence: 0.5,
  staleAfterMs: 500,
  trackingLostMs: 500,
});

// 摄像头预览采用镜像显示，而 MediaPipe Landmark 保持原始图像坐标。
// 所有 Pose 赛车模式只在检测器输出边界统一一次水平方向；键盘和游戏层不使用该配置。
export const POSE_HORIZONTAL_DIRECTION = Object.freeze({
  mirroredPreview: true,
});

// 单手举起赛车转向：将左/右方向意图映射为持续转向输入。
// 进入与退出阈值分离形成迟滞，确认时间控制在自然动作的 100～180ms 范围。
export const GESTURE_STEERING = Object.freeze({
  enterThreshold: 0.14,
  exitThreshold: 0.07,
  smoothing: 0.75,
  confirmMs: 120,
  cooldownMs: 140,
  minShoulderWidth: 0.04,
});

// 画面覆盖检测只负责判断动作所需部位是否完整入镜，不改变任何动作阈值。
export const POSE_COVERAGE = Object.freeze({
  minVisibility: 0.6,
});

// 站位与画面覆盖引导。所有空间阈值均使用 MediaPipe 归一化坐标或身体比例。
// 进入/退出阈值分离用于状态滞回，不参与正式动作判定。
export const POSE_FRAMING = Object.freeze({
  enabled: true,
  showOverlay: true,
  minVisibility: 0.6,
  centerEnterOffsetX: 0.11,
  centerExitOffsetX: 0.16,
  tooCloseEnterTorsoHeight: 0.43,
  tooCloseExitTorsoHeight: 0.38,
  tooCloseEnterShoulderWidth: 0.42,
  tooCloseExitShoulderWidth: 0.36,
  tooCloseEnterBoundsHeight: 0.93,
  tooCloseExitBoundsHeight: 0.87,
  tooFarEnterTorsoHeight: 0.15,
  tooFarExitTorsoHeight: 0.18,
  tooFarEnterShoulderWidth: 0.11,
  tooFarExitShoulderWidth: 0.14,
  frontFacingMinShoulderTorsoRatio: 0.42,
  statusConfirmMs: 450,
  criticalConfirmMs: 300,
  noBodyConfirmMs: 400,
  boundsSmoothing: 0.28,
  readyMessageMs: 1800,
});

// 赛车开局校准：连续采集自然站立姿态，超时后允许用户主动重试。
export const RACING_CALIBRATION = Object.freeze({
  durationMs: 2000,
  timeoutMs: 8000,
  minSamples: 20,
  maxAngleStdDevDeg: 3.5,
  tiltHoldMs: 700,
  tiltMinSamples: 8,
  tiltMinCaptureDeg: 6,
  tiltMaxStdDevDeg: 2.5,
  stepTimeoutMs: 10000,
  handHoldMs: 600,
  handMinSamples: 6,
  handMinCaptureMargin: 0.03,
  handMaxStdDev: 0.03,
  minSteerRangeDeg: 8,
  maxSteerRangeDeg: 24,
  swayDeadZoneMultiplier: 2,
  maxSteerDeadZoneRatio: 0.6,
  minStepAmplitude: 0.16,
  stepThresholdRatio: 0.65,
  maxStepThreshold: 0.32,
  handAdaptRatio: 0.35,
  minHandRaiseMargin: 0,
  maxHandRaiseMargin: 0.08,
});

// 仅用于开发测试。设为 true 显示面板，面板仍可在界面上关闭。
export const RACING_DEBUG = Object.freeze({
  enabled: false,
});

// 开发模式性能监控。只调整推理调度频率，不改变动作定义、阈值或输入分辨率。
export const POSE_PERFORMANCE = Object.freeze({
  windowMs: 5000,
  minimumInferenceSamples: 12,
  levelEvaluationIntervalMs: 500,
  degradeEnterP95Ms: 70,
  degradeExitP95Ms: 45,
  degradeConfirmMs: 3000,
  recoverConfirmMs: 6000,
  minimumLevelDurationMs: 8000,
  degradedMinInferenceIntervalMs: 66,
  maxSessionGapMs: 250,
});

// 标准视频回归日志默认关闭，仅供显式测试模式使用。
export const POSE_TEST_LOGGING = Object.freeze({
  enabled: false,
  schemaVersion: 1,
  actionParametersVersion: 'pose-control-v1-calibration-v1-arbitration-v1',
  maxEntries: 120000,
});

// 非医疗性质动作表现指标。阈值仅用于统计可信度和展示，不改变正式动作判定。
export const POSE_QUALITY = Object.freeze({
  trackingWindowSamples: 60,
  steeringWindowSamples: 90,
  minSteeringSamples: 12,
  steeringDirectionThreshold: 0.2,
  steeringNeutralMaxAbs: 0.1,
  steeringNoiseScale: 0.24,
  rhythmMinSteps: 4,
  rhythmMaxIntervalCv: 0.5,
  balanceMinStepsPerSide: 2,
  activeAmplitudeThreshold: 0.15,
  responsivenessActionThreshold: 0.18,
  responsivenessControlThreshold: 0.2,
  maxSampleGapMs: 250,
  minimumSessionSamples: 30,
  insufficientTrackingRatio: 0.6,
  goodTrackingRatio: 0.85,
  warningRepeatMinimum: 3,
  summaryWarningLimit: 3,
});

// 赛车转向识别：使用躯干角度和毫秒时间，避免受画布尺寸与帧率影响。
export const CITY_STEERING = Object.freeze({
  minVisibility: 0.45,
  deadZoneDeg: 2.0,
  fullSteerDeg: 10,
  smoothingTimeMs: 60,
  lostHoldMs: 250,
  returnToCenterTimeMs: 140,
});

// 原地踏步识别：空间阈值均为相对躯干长度的比例。
export const STEP_DETECTION = Object.freeze({
  minVisibility: 0.6,
  raiseThreshold: 0.16,
  releaseThreshold: 0.07,
  minStepIntervalMs: 220,
  maxAlternationGapMs: 1800,
  lostResetMs: 500,
  rateWindowMs: 4000,
  rateMaxSamples: 8,
  rateDecayDelayMs: 500,
  rateDecayMs: 1800,
  ankleWeight: 0.2,
});

// 双手抬起技能识别：只负责保持、冷却和重新解锁。
export const HANDS_RAISED_BOOST = Object.freeze({
  minVisibility: 0.6,
  holdMs: 280,
  cooldownMs: 2000,
  raiseMargin: 0.015,
  releaseMargin: 0.025,
});

// 组合动作仲裁：仅抑制踏步引起的周期性小幅躯干摆动，不关闭任何正式动作。
export const ACTION_ARBITRATION = Object.freeze({
  activeStepWindowMs: 700,
  swayWindowMs: 1200,
  swayMinAngleDeg: 1.5,
  swayMinReversals: 2,
  steppingDeadZoneExtraDeg: 2,
  swaySuppressionMaxAngleDeg: 6,
});

// 赛车行为映射：保持现有车道、速度和加速反馈参数不变。
export const RACING_GAMEPLAY = Object.freeze({
  laneEnterSteer: 0.28,
  laneCenterSteer: 0.07,
  laneCooldownMs: 300,
  fullStepRate: 3,
  kneeMotionRetain: 0.85,
  kneeMotionInput: 0.15,
  stepSpeedScale: 1.5,
  speedRetain: 0.92,
  speedInput: 0.08,
  bodyCruiseInput: 0.72,
  bodyStepBonusInput: 0.28,
  bodyCruiseSpeed: 2.05,
  bodyStepBonusSpeed: 0.42,
  bodyCruiseResponse: 0.12,
  trackingGraceMs: 520,
  trackingFallbackSpeed: 1.28,
  predictiveSteerAssist: 0.28,
  predictiveStepAssist: 0.35,
  predictiveMinimumConfidence: 0.55,
  predictiveWeakAuthority: 0.12,
  predictiveStrongAuthority: 0.2,
  predictiveBrakeAuthority: 0.18,
  boostRetain: 0.88,
  boostImpulse: 0.65,
  speedImpulse: 0.75,
});

// 骨架连线（用关键点索引表示），用于绘制玩家轮廓
export const SKELETON = [
  [LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER],
  [LM.LEFT_SHOULDER, LM.LEFT_ELBOW],
  [LM.LEFT_ELBOW, LM.LEFT_WRIST],
  [LM.RIGHT_SHOULDER, LM.RIGHT_ELBOW],
  [LM.RIGHT_ELBOW, LM.RIGHT_WRIST],
  [LM.LEFT_SHOULDER, LM.LEFT_HIP],
  [LM.RIGHT_SHOULDER, LM.RIGHT_HIP],
  [LM.LEFT_HIP, LM.RIGHT_HIP],
  [LM.LEFT_HIP, LM.LEFT_KNEE],
  [LM.RIGHT_HIP, LM.RIGHT_KNEE],
];

// 需要发光描点的关键点
export const JOINT_POINTS = [
  LM.NOSE,
  LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER,
  LM.LEFT_ELBOW, LM.RIGHT_ELBOW,
  LM.LEFT_WRIST, LM.RIGHT_WRIST,
  LM.LEFT_HIP, LM.RIGHT_HIP,
];

// 图片资源
export const ASSETS = {
  sky: 'assets/img/sky-bg.png',
  cloud: 'assets/img/cloud-blue-v2.png',
  star: 'assets/img/star-yellow-v2.png',
  dark: 'assets/img/cloud-dark-v2.png',
  chime: 'assets/img/windchime-green-v2.png',
  bubble: 'assets/img/bubble-v2.png',
};

// 四个阶段（权重用于按总时长分配秒数：1/6, 2/6, 2/6, 1/6 → 对应 30/60/60/30 of 180s）
export const PHASES = [
  { key: 'warmup',  name: '热身激活', hint: '跟着提示活动身体，准备进入训练',     color: '#7fc6ff', weight: 1 },
  { key: 'stretch', name: '目标任务', hint: '完成当前动作，点亮目标并获得能量',   color: '#ffcf5c', weight: 2 },
  { key: 'dodge',   name: '反应挑战', hint: '观察障碍或攻击，及时做出反应',       color: '#8a93a8', weight: 2 },
  { key: 'relax',   name: '稳定收尾', hint: '缓慢稳定地完成最后阶段',             color: '#8fe0c0', weight: 1 },
];

// 时长模式（秒）
export const MODES = [
  { key: 'city', label: globalThis.island?.launch?.gameId === 'racing' ? '海边赛车道' : '城市赛车', sub: '约 1 分钟', seconds: 60, theme: 'city', icon: '🚗', badge: '元境章节 01', feature1: '协调激活', feature2: '重心控制', intro: '身体倾斜控制路线，踏步蓄能，抬臂越障', cover: '道路与城市灯带将实时映射你的动作稳定性。' },
  { key: 'fantasy', label: '遗迹奔逃', sub: '约 3 分钟', seconds: 180, theme: 'fantasy', icon: '◆', badge: '元境章节 02', feature1: '石像追猎', feature2: '连击闯关', intro: '逃离苏醒的石像守卫，沿金币路线穿越雨林遗迹', cover: '在三轨遗迹中换道、跳跃与滑行，连续闪避会拉开追兵距离。' },
  { key: 'ninja', label: '忍者对决', sub: '约 5 分钟', seconds: 300, theme: 'ninja', icon: '🥷', badge: '元境章节 03', feature1: '肩颈活动', feature2: '反应训练', intro: '格挡、闪避与开肩，抵挡疲劳残影', cover: 'PoseVerse Agent 会根据表现降低敌人速度并简化路线。' },
];

// 拉伸阶段中星星要求的动作
export const STAR_ACTIONS = [
  { action: 'handsUp',   prompt: '双手举过头顶，保持 2 秒' },
  { action: 'armsOpen',  prompt: '双臂打开，展开胸腔，保持 2 秒' },
  { action: 'reachLeft', prompt: '右手伸向左上方，侧伸保持 2 秒' },
  { action: 'reachRight',prompt: '左手伸向右上方，侧伸保持 2 秒' },
];

// 今日状态 → 难度参数
export const STATUSES = [
  {
    key: 'stiff', emoji: '🧎', label: '久坐肩颈紧',
    desc: '多做双手上举、双臂打开与侧伸',
    spawnMul: 1.0, speedMul: 0.9, dodgeMul: 0.7, chimeBias: 1.0,
    starWeights: { handsUp: 3, armsOpen: 3, reachLeft: 2, reachRight: 2 },
  },
  {
    key: 'tired', emoji: '😮‍💨', label: '有点疲惫',
    desc: '降低速度，减少躲避强度',
    spawnMul: 0.8, speedMul: 0.72, dodgeMul: 0.5, chimeBias: 1.2,
    starWeights: { handsUp: 2, armsOpen: 2, reachLeft: 1, reachRight: 1 },
  },
  {
    key: 'quick', emoji: '⚡', label: '想快速活动',
    desc: '提高云朵出现频率',
    spawnMul: 1.4, speedMul: 1.15, dodgeMul: 1.0, chimeBias: 0.8,
    starWeights: { handsUp: 2, armsOpen: 2, reachLeft: 2, reachRight: 2 },
  },
  {
    key: 'calm', emoji: '🍃', label: '想轻松放松',
    desc: '多出现风铃保持动作',
    spawnMul: 0.8, speedMul: 0.68, dodgeMul: 0.4, chimeBias: 1.8,
    starWeights: { handsUp: 2, armsOpen: 2, reachLeft: 1, reachRight: 1 },
  },
  {
    key: 'challenge', emoji: '🔥', label: '想挑战一下',
    desc: '加快乌云速度，增加连续目标',
    spawnMul: 1.55, speedMul: 1.4, dodgeMul: 1.4, chimeBias: 0.7,
    starWeights: { handsUp: 2, armsOpen: 2, reachLeft: 3, reachRight: 3 },
  },
];

// 内部渲染分辨率（画布逻辑尺寸），实际显示按 CSS 拉伸/裁切
export const RENDER = { W: 1280, H: 720 };

// 触碰判定：手腕的有效半径（占画布高度比例）—— 旧 2D 用，保留兼容
export const HAND_RADIUS_RATIO = 0.055;
// 星星 / 风铃保持判定所需时间（毫秒）
export const HOLD_MS = 2000;

// ============ 3D 世界（单位 ≈ 米，原点在髋部中心抬高后的地面坐标系）============
export const WORLD = {
  hipHeight: 1.0,        // 髋部中心离地高度
  // 目标物可达区域：身体前方一个较浅的弧面（按真人模型尺度调，便于辨认且够得着）
  reach: { xMin: -0.62, xMax: 0.62, yMin: 1.1, yMax: 1.82, zMin: 0.14, zMax: 0.46 },
};

// 各类目标的 3D 命中半径（米）—— 适当缩小，留出间距更清晰
export const TARGET_RADIUS = {
  cloud: 0.2,
  bubble: 0.16,
  star: 0.24,
  dark: 0.26,
  chime: 0.2,
};

// 手腕额外命中半径（米）：手腕中心到目标中心 < 目标半径 + 此值 即命中
export const HAND_HIT = 0.24;

// 星星动作对应的 3D 世界出现位置（散布在身体四周，避免糊在脸上）
export const STAR_WORLD_POS = {
  handsUp:    { x: 0,     y: 1.82, z: 0.3 },
  armsOpen:   { x: 0,     y: 1.45, z: 0.42 },
  reachLeft:  { x: -0.58, y: 1.62, z: 0.36 },
  reachRight: { x: 0.58,  y: 1.62, z: 0.36 },
};

// 目标颜色（3D 材质用，偏鲜艳，配合 Bloom 辉光）
export const TARGET_COLORS = {
  cloud:  { color: 0x9fb0ff, emissive: 0x6a78ff },
  bubble: { color: 0xa9f0ff, emissive: 0x5ec8ff },
  star:   { color: 0xffd34d, emissive: 0xffae1f },
  dark:   { color: 0x5a6478, emissive: 0x2a3146 },
  chime:  { color: 0x86f0c0, emissive: 0x1fd28a },
};
