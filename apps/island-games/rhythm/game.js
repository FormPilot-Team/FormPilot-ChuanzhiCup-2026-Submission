import {
  MIN_BPM,
  MAX_BPM,
  tempoPreferences,
  setPracticeRate,
} from './tempo-control.js';
import { TRACKING_MS } from './warmup.js';
import { loadVision } from './vision-runtime.js';
import { estimateTempo } from './tempo-analysis.js';
import { nextLaneNote } from './lane-appearance.js';
import { HandChartJudge } from './hand-chart-judge.js';
import { HandDanceInput, HandMoveInput } from './hand-dance-input.js';
import {
  saveLocalMusic,
  listLocalMusic,
  deleteLocalMusic,
} from './music-store.js';
import { mountChartEditor } from './chart-editor-ui.js';
import {
  loadMusicChart,
  gameEvents,
  validateChart,
} from './chart-editor-model.js';
import { BUILTIN_SPECIAL } from './special-levels.js';
import { SpecialJudge, JumpDetector } from './special-judge.js';
import { analyzeSpecialAudio } from './special-audio.js';
import { resultSummary } from './result-summary.js';
import {
  judgementWindows,
  hitWindow,
  NoteChart,
  PoseStepper,
  poseFeatures,
  inspectPose,
  StandingCalibrator,
  framingFeedback,
  selectPlayerPose,
  PlayerPoseTracker,
  poseFailureMessage,
} from './rhythm-core.js';
import { AUDIO_CHARTS } from './level-charts.js';
const $ = (id) => document.getElementById(id);
const musicPlayer = $('musicPlayer');
const tempoPrefs = tempoPreferences(() => localStorage);
let sourceTempo = 82;
const practiceRate = () => tempo / sourceTempo;
let started = false,
  paused = false,
  beat = 0,
  score = 0,
  combo = 0,
  hits = 0,
  total = 0,
  tempo = 82,
  difficulty = 'normal';
let maxCombo = 0,
  resultOpen = false,
  lastResult = null;
let musicBaseVolume = 0.8,
  musicAccent = null;
let effectVolume = 0.6,
  effectMuted = false;
const activeHitSounds = new Set();
function clearHitSounds() {
  musicAccent = null;
  musicPlayer.volume = musicBaseVolume;
  for (const sound of activeHitSounds) {
    try {
      sound.stop();
    } catch {}
  }
  activeHitSounds.clear();
}
let timer = null,
  runVersion = 0,
  launching = false,
  elapsedMs = 0,
  clockStartedAt = 0,
  chart = null;
let audioUrl = null,
  audioContext = null,
  lastInputAt = -Infinity,
  lastHitAt = -Infinity;
let calibrationReady = false,
  lastValidPoseAt = 0,
  autoStartEnabled = true,
  suppressSetupAutoStart = false;
let cameraStream = null,
  poseLandmarker = null,
  poseAnimation = 0,
  lastVideoTime = -1,
  lastInferenceAt = 0;
const stepper = new PoseStepper();
const jumpDetector = new JumpDetector(),
  importedSpecial = new Map(),
  specialRevisions = new Map(),
  specialImportsPending = new Set();
let specialPose = { valid: false, left: false, right: false };
const specialTrack = () =>
  importedSpecial.get(mode + ':' + levelIndex) ||
  BUILTIN_SPECIAL[mode + ':' + levelIndex];
const usesSpecial = () => ['balance', 'jump', 'custom'].includes(mode);
const standingCalibrator = new StandingCalibrator({ requiredMs: TRACKING_MS });
const playerTracker = new PlayerPoseTracker();
let poseIssue = '',
  poseTarget = null,
  manualPause = false,
  groundRecoverySince = null;
const noteElements = new Map();
const cameraCard = document.querySelector('.camera-card'),
  cameraVideo = $('cameraPreview'),
  cameraStatus = $('cameraStatus');
function setCameraMinimized(on) {
  const minimized = !!on && !!cameraStream;
  document.body.dataset.cameraMinimized = minimized ? '1' : '0';
}
const LEVELS = {
  daily: [
    ['晨光步道', 82, '柔和的四拍晨练'],
    ['海风回响', 88, '稳定的海岸律动'],
    ['午后轻摆', 76, '轻松的交替步伐'],
    ['星光小径', 92, '明亮的夜行节拍'],
    ['城市呼吸', 96, '适合久坐后的唤醒'],
    ['雨巷漫步', 80, '留白更多的舒缓关卡'],
    ['跃动周末', 104, '更连贯的活力节奏'],
    ['公园慢拍', 70, '适合初次体验'],
    ['晨鸟点点', 86, '短句交替的注意力练习'],
    ['四季同行', 100, '收束全套日常挑战'],
  ],
  minzheng: [
    ['闽筝·清泉', 68, '低密度入门练习'],
    ['闽筝·渔舟', 72, '均匀的左右交替'],
    ['闽筝·月影', 76, '舒缓的呼吸节奏'],
    ['闽筝·花灯', 82, '轻快但不过载'],
    ['闽筝·远山', 70, '安静的收束练习'],
  ],
};
LEVELS.balance = [
  ['晨雾定心', 68, '平衡练习 · 普通音块与持续抬脚音块'],
  ['湖面微光', 70, '平衡练习 · 普通音块与持续抬脚音块'],
  ['竹影静立', 72, '平衡练习 · 普通音块与持续抬脚音块'],
  ['云间慢行', 74, '平衡练习 · 普通音块与持续抬脚音块'],
  ['海岸守望', 76, '平衡练习 · 普通音块与持续抬脚音块'],
  ['月下平衡', 72, '平衡练习 · 普通音块与持续抬脚音块'],
  ['森林呼吸', 78, '平衡练习 · 普通音块与持续抬脚音块'],
  ['星轨停驻', 80, '平衡练习 · 普通音块与持续抬脚音块'],
  ['山巅静风', 76, '平衡练习 · 普通音块与持续抬脚音块'],
  ['流光凝定', 82, '平衡练习 · 普通音块与持续抬脚音块'],
];
LEVELS.jump = [
  ['轻跃晨光', 84, '弹跳练习 · 普通音块与双脚连接音块'],
  ['气泡乐园', 88, '弹跳练习 · 普通音块与双脚连接音块'],
  ['林间小跳', 90, '弹跳练习 · 普通音块与双脚连接音块'],
  ['云朵弹簧', 92, '弹跳练习 · 普通音块与双脚连接音块'],
  ['沙滩跃步', 94, '弹跳练习 · 普通音块与双脚连接音块'],
  ['星星蹦点', 96, '弹跳练习 · 普通音块与双脚连接音块'],
  ['城市跃动', 98, '弹跳练习 · 普通音块与双脚连接音块'],
  ['彩虹节拍', 100, '弹跳练习 · 普通音块与双脚连接音块'],
  ['山谷回弹', 96, '弹跳练习 · 普通音块与双脚连接音块'],
  ['跃向晴空', 104, '弹跳练习 · 普通音块与双脚连接音块'],
];
const PATTERNS = {
  daily: [
    { p: [0, 1, 0, 1], tone: 440, accent: 660, density: 1 },
    { p: [0, 0, 1, 1, 0, 1], tone: 392, accent: 587, density: 1 },
    { p: [0, 1, 1, 0], tone: 523, accent: 784, density: 1 },
    { p: [0, 1, 0, 0, 1, 1], tone: 330, accent: 659, density: 1 },
    { p: [1, 0, 1, 1, 0, 1, 0, 0], tone: 466, accent: 698, density: 1 },
    { p: [0, 0, 1, 0, 0, 1], tone: 349, accent: 523, density: 1 },
    { p: [0, 1, 1, 0, 1, 0, 1, 1], tone: 494, accent: 740, density: 1 },
    { p: [0, 1], tone: 262, accent: 392, density: 1 },
    { p: [0, 0, 1, 1, 0, 0, 1, 0], tone: 587, accent: 880, density: 1 },
    { p: [0, 1, 0, 1, 1, 0, 1, 0], tone: 370, accent: 554, density: 1 },
  ],
  minzheng: [
    { p: [0, 1, 0, 1], tone: 330, accent: 494, density: 1 },
    { p: [0, 0, 1, 1], tone: 294, accent: 440, density: 1 },
    { p: [0, 1, 1, 0], tone: 277, accent: 415, density: 1 },
    { p: [0, 1, 0, 0, 1, 0], tone: 392, accent: 587, density: 1 },
    { p: [1, 0, 0, 1], tone: 247, accent: 370, density: 1 },
  ],
};
let currentPattern = [0, 1],
  currentTone = 440,
  currentAccent = 660;
for (const key of ['balance', 'jump'])
  PATTERNS[key] = LEVELS[key].map(() => ({
    p: [0, 1],
    tone: 440,
    accent: 660,
    density: 1,
  }));
// Keep existing daily storage slots. The five pavilion tracks follow them.
const handSongs = [...LEVELS.daily, ...LEVELS.minzheng];
const handPatterns = [...PATTERNS.daily, ...PATTERNS.minzheng];
const handCollections = { handdance: 'daily', handmove: 'daily' };
for (const kind of Object.keys(handCollections)) {
  const opening = kind === 'handdance';
  LEVELS[kind] = handSongs.map(([name, bpm]) => [
    (opening ? '手势张合 · ' : '手势移动 · ') + name,
    bpm,
    opening
      ? '握拳复位，跟随左右音块张开对应手掌'
      : '手掌移至对应侧，音块到线时继续移动触碰',
  ]);
  PATTERNS[kind] = handPatterns;
}
const moveInput = new HandMoveInput();
const danceInput = new HandDanceInput({ openDwellMs: 0 });
let handStableSince = null;
const customTrack = {
  url: null,
  name: '未导入音乐',
  tempo: 82,
  revision: 0,
};
LEVELS.custom = [
  ['未导入音乐', 82, '导入你喜欢的音乐，创建自己的踏步练习'],
];
PATTERNS.custom = [{ p: [0, 1], tone: 440, accent: 660, density: 1 }];

let mode = 'daily',
  levelIndex = 0,
  savedSessions = {},
  editorOpen = false,
  flowConfirmed = false;
function isHandMode() {
  return (
    mode === 'handdance' ||
    mode === 'handmove' ||
    (mode === 'custom' &&
      (specialTrack()?.inputMode || $('customInputMode').value) === 'hand')
  );
}
function inputModeName() {
  return mode === 'handmove'
    ? '手势移动'
    : isHandMode()
      ? '手势张合'
      : '踏步';
}
function readinessMessage() {
  return isHandMode()
    ? '请保持双手手掌、手指和手腕完整入镜，稳定识别3秒后完成热身'
    : '请开启摄像头，并保持双髋、双踝和双脚完整入镜，稳定识别 3 秒';
}
function scoringDifficulty() {
  return isHandMode() ? 'hand-' + difficulty : difficulty;
}
function editorMusicId() {
  return specialTrack()?.musicId || sessionKey();
}
function savedEditorChart() {
  try {
    const doc = loadMusicChart(localStorage, mode, editorMusicId());
    return doc && doc.mode === mode && doc.musicId === editorMusicId()
      ? { ...doc, inputMode: isHandMode() ? 'hand' : 'step' }
      : null;
  } catch (error) {
    syncStatus('保存谱面无法读取：' + error.message);
    return null;
  }
}
function savedChartConflict() {
  const saved = savedEditorChart();
  return !!saved && !validateChart(saved).ok;
}

function currentAudioChart() {
  return ['custom', 'balance', 'jump'].includes(mode)
    ? null
    : AUDIO_CHARTS[
        mode === 'minzheng' ? levelIndex + 11 : levelIndex + 1
      ] || null;
}
function chartUnavailable() {
  if (specialImportsPending.has(sessionKey())) return true;
  if (mode === 'custom' && customTrack.analysisFailed) return true;
  if (['balance', 'jump'].includes(mode))
    return !specialTrack()?.notes?.length;
  const data = currentAudioChart();
  return !!data && data.status !== 'ready';
}
function createCurrentChart(duration, { automatic = false } = {}) {
  const edited = automatic ? null : savedEditorChart();
  if (edited && validateChart(edited).ok)
    return new (isHandMode() ? HandChartJudge : SpecialJudge)(
      gameEvents(edited),
      {
        duration: edited.duration,
        tempo: sourceTempo,
        handKind: mode === 'handmove' ? 'move' : 'close',
      },
    );
  if (usesSpecial() && specialTrack()?.notes) {
    duration = specialTrack().duration;
    return new (isHandMode() ? HandChartJudge : SpecialJudge)(
      specialTrack()
        .notes.filter((n) => (n.end ?? n.at) < duration - 2000)
        .map((n) => ({ ...n, state: 'pending' })),
      {
        duration,
        tempo: sourceTempo,
        handKind: mode === 'handmove' ? 'move' : 'close',
      },
    );
  }
  const data = currentAudioChart();
  if (!data)
    return new NoteChart({
      pattern: currentPattern,
      tempo: sourceTempo,
      duration,
    });
  return new NoteChart({
    tempo: sourceTempo,
    duration: Math.min(duration, data.durationMs),
    timing: 'audio-onsets',
    notes: data.notes
      .filter(
        (n) =>
          n[0] <
          Math.min(duration, data.durationMs) - hitWindow('easy') - 300,
      )
      .map(([at, right, strength], id) => ({
        id,
        at,
        side: right ? 'right' : 'left',
        strength,
        state: 'pending',
      })),
  });
}
function levelIdentity(kind, slot) {
  const hand = Object.hasOwn(handCollections, kind);
  const pavilion = hand && slot >= LEVELS.daily.length;
  const section = hand ? (pavilion ? 'minzheng' : 'daily') : kind;
  const index = pavilion ? slot - LEVELS.daily.length : slot;
  const names = {
    daily: '日常游玩',
    minzheng: '闽筝曲',
    balance: '平衡练习',
    jump: '弹跳练习',
  };
  const path = hand
    ? ['手势模式', kind === 'handmove' ? '手势移动' : '手势张合', names[section]]
    : kind === 'custom'
      ? ['音乐工坊', '自定义音乐']
      : ['踏步模式', names[section]];
  const name = LEVELS[section]?.[index]?.[0];
  return {
    path: path.join(' › '),
    number: '第 ' + String(index + 1).padStart(2, '0') + ' 关',
    name: name || '关卡名称暂不可用',
  };
}
document.addEventListener('rhythm-level-info', ({ detail }) => {
  detail.info = levelIdentity(detail.mode, detail.slot);
});
function historyKey() {
  return 'rhythm-history:' + mode + ':' + levelIndex;
}
function readHistory() {
  try {
    const list = JSON.parse(localStorage.getItem(historyKey()) || '[]');
    return Array.isArray(list)
      ? list.filter((x) => x && Number.isFinite(x.score) && x.score >= 0)
      : [];
  } catch {
    return [];
  }
}
function previousBestScore() {
  const list = readHistory();
  return list.length ? Math.max(...list.map((x) => x.score)) : null;
}
function recordHistory(result) {
  const accuracy = result
    ? Math.round(result.completion)
    : total
      ? Math.round((hits / total) * 100)
      : 0;
  const item = {
    score,
    accuracy,
    at: new Date().toLocaleString(),
    maxCombo,
    rank: result?.rank,
    counts: result?.counts,
  };
  const list = readHistory();
  list.push(item);
  list.sort((a, b) => b.score - a.score || b.accuracy - a.accuracy);
  try {
    localStorage.setItem(historyKey(), JSON.stringify(list.slice(0, 10)));
  } catch {}
  renderHistory();
}
function renderHistory() {
  const info = levelIdentity(mode, levelIndex);
  text('historyLevel', info.path + ' › ' + info.number + ' · ' + info.name);
  const el = $('historyList');
  if (!el) return;
  const list = readHistory(),
    escape = (value) =>
      String(value ?? '').replace(
        /[&<>"']/g,
        (c) =>
          ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;',
          })[c],
      );
  el.innerHTML = list.length
    ? list
        .map(
          (x, i) =>
            '<li><span>#' +
            (i + 1) +
            ' ' +
            x.score +
            ' 分</span><small>' +
            escape(x.accuracy) +
            '% · ' +
            escape(x.at) +
            '</small></li>',
        )
        .join('')
    : '<li>暂无记录</li>';
}
function dismissResults() {
  resultOpen = false;
  document.dispatchEvent?.(new Event('rhythm-result-dismiss'));
}
document.addEventListener('rhythm-result-closed', () => {
  resultOpen = false;
});
document.addEventListener('rhythm-result-replay', () => {
  flowConfirmed = true;
  dismissResults();
  resetCalibration();
  manualPause = false;
  autoStartEnabled = true;
  showJudgement(isHandMode() ? '开始手势' : '开始踏步');
  syncStatus('请完整入镜并站稳 3 秒，完成热身后开始新一局');
});
function text(id, value) {
  if ($(id).textContent !== String(value)) $(id).textContent = value;
}
function showJudgement(value) {
  text('judge', value);
  $('judge').dataset.grade = ['PERFECT', 'GREAT', 'GOOD', 'MISS'].includes(
    value,
  )
    ? value
    : '';
  if (['PERFECT', 'GREAT', 'GOOD', 'MISS'].includes(value)) {
    text(
      'scoreFeedback',
      value === 'MISS'
        ? 'MISS · 未命中，跟随下一拍'
        : value + ' · 命中节拍',
    );
    $('scoreFeedback').dataset.grade = value;
  }
}
function syncStatus(message) {
  if (isHandMode())
    message = message
      .replaceAll('双髋、双踝和双脚', '双手')
      .replaceAll('左脚', '左手')
      .replaceAll('右脚', '右手')
      .replaceAll('抬脚', '张掌')
      .replaceAll('抬起', '张掌')
      .replaceAll('踏步', '手势舞')
      .replaceAll('站立校准', '手部校准')
      .replaceAll('站稳', '保持双手稳定')
      .replaceAll('手势舞', inputModeName());
  text('status', message);
  cameraStatus.textContent = message;
}
function comboTier(value) {
  return value >= 60
    ? { bonus: 0.3, color: '#ff6b7c', suffix: '!!!' }
    : value >= 50
      ? { bonus: 0.2, color: '#ffd36b', suffix: '!!' }
      : value >= 30
        ? { bonus: 0.15, color: '#bc8cff', suffix: '!!' }
        : value >= 20
          ? { bonus: 0.1, color: '#68b5ff', suffix: '!' }
          : value >= 10
            ? { bonus: 0.05, color: '#72e8a4', suffix: '!' }
            : { bonus: 0, color: '#d3c6e3', suffix: '' };
}
function render(progressTime = elapsedMs) {
  text('score', String(score).padStart(6, '0'));
  const tier = comboTier(combo),
    comboLabel = String(combo).padStart(2, '0') + tier.suffix,
    comboEl = $('combo');
  comboEl.style.color = tier.color;
  comboEl.dataset.color = tier.color;
  comboEl.dataset.bonus = String(tier.bonus);
  if (comboEl._dottext) comboEl._dottext.set(comboLabel);
  else text('combo', comboLabel);
  text('accuracy', total ? Math.round((hits / total) * 100) + '%' : '—');
  $('progress').style.width =
    Math.min(1, progressTime / (chart?.duration || 180000)) * 100 + '%';
}
function unlockAudio() {
  try {
    audioContext ??= new AudioContext();
    if (audioContext.state === 'suspended')
      audioContext.resume().catch(() => {});
  } catch {}
}
function hitSound() {
  if (
    effectMuted ||
    effectVolume <= 0 ||
    !audioContext ||
    audioContext.state !== 'running'
  )
    return;
  const at = audioContext.currentTime;
  // Short, quiet bell; only called after a note has successfully changed to hit.
  for (const [frequency, peak] of [
    [1567.98, 0.055],
    [3135.96, 0.01],
  ]) {
    const oscillator = audioContext.createOscillator(),
      gain = audioContext.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(frequency, at);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(peak * effectVolume, at + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.12);
    oscillator.connect(gain).connect(audioContext.destination);
    activeHitSounds.add(oscillator);
    oscillator.start(at);
    oscillator.stop(at + 0.14);
    oscillator.onended = () => {
      activeHitSounds.delete(oscillator);
      oscillator.disconnect();
      gain.disconnect();
    };
  }
}
// Delegated click feedback also covers dynamically created editor and result buttons.
function buttonSound() {
  if (
    effectMuted ||
    effectVolume <= 0 ||
    !audioContext ||
    audioContext.state !== 'running'
  )
    return;
  const at = audioContext.currentTime,
    oscillator = audioContext.createOscillator(),
    gain = audioContext.createGain();
  oscillator.type = 'sine';
  oscillator.frequency.setValueAtTime(880, at);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(0.035 * effectVolume, at + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.085);
  oscillator.connect(gain).connect(audioContext.destination);
  activeHitSounds.add(oscillator);
  oscillator.start(at);
  oscillator.stop(at + 0.1);
  oscillator.onended = () => {
    activeHitSounds.delete(oscillator);
    oscillator.disconnect();
    gain.disconnect();
  };
}
const uiAudioCache = new Map();
let currentUiAudio = null;
function playUiSound(name = 'ui-click') {
  if (
    document.body.dataset.flowScreen === 'play' ||
    effectMuted ||
    effectVolume <= 0
  )
    return;
  if (typeof Audio === 'undefined') {
    buttonSound();
    return;
  }
  try {
    currentUiAudio?.pause();
    let audio = uiAudioCache.get(name);
    if (!audio) {
      audio = new Audio(
        (globalThis.RHYTHM_AUDIO
          ? './special-audio/ui/'
          : new URL('./audio/ui/', import.meta.url).href) +
          name +
          '.wav',
      );
      audio.preload = 'auto';
      uiAudioCache.set(name, audio);
    }
    audio.currentTime = 0;
    audio.volume = Math.min(1, effectVolume);
    currentUiAudio = audio;
    audio.play().catch(() => buttonSound());
  } catch {
    buttonSound();
  }
}
document.addEventListener('change', (event) => {
  if (event.target?.id === 'level') playUiSound('ui-click');
});
document.addEventListener(
  'click',
  (event) => {
    const button = event.target?.closest?.(
      'button,[role="button"],label.upload',
    );
    if (
      !button ||
      button.disabled ||
      button.getAttribute('aria-disabled') === 'true' ||
      button.id === 'left' ||
      button.id === 'right'
    )
      return;

    const name = 'ui-click';
    unlockAudio();
    playUiSound(name);
  },
  true,
);
function timeNow() {
  if (!started || paused) return elapsedMs;
  if (audioUrl && musicPlayer.currentSrc && !musicPlayer.ended)
    return musicPlayer.currentTime * 1000;
  return elapsedMs + (performance.now() - clockStartedAt) * practiceRate();
}
function clearNotes() {
  clearHitSounds();
  for (const side of ['left', 'right']) showPadAction(side, '');
  for (const el of noteElements.values()) el.remove();
  noteElements.clear();
  $('notes').replaceChildren();
}
const guiding = () => document.body.dataset.v2Stage === 'calibration';
function warmFrame(ready, actions = [], hint = '', tracked = ready) {
  if (!guiding()) return;
  document.dispatchEvent(
    new CustomEvent('rhythm-warmup-frame', {
      detail: { ready, actions, hint, tracked },
    }),
  );
}
function resetCalibration() {
  handStableSince = null;
  danceInput.reset();
  moveInput.reset();
  groundRecoverySince = null;
  jumpDetector.reset();
  specialPose = { valid: false, left: false, right: false };
  calibrationReady = false;
  stepper.reset();
  standingCalibrator.reset();
  poseIssue = '';
}
function pauseGame(
  message = '请保持双髋、双踝和双脚完整入镜，稳定识别 3 秒后自动继续',
  { manual = false, recognition = false } = {},
) {
  clearHitSounds();
  document.dispatchEvent?.(new Event('rhythm-feedback-clear'));
  manualPause = manual;
  if (recognition) setCameraMinimized(false);
  if (isHandMode()) {
    flowConfirmed = false;
    document.body.dataset.handPaused = 'true';
  }
  elapsedMs = timeNow();
  paused = true;
  launching = false;
  runVersion++;
  cancelAnimationFrame(timer);
  musicPlayer.pause();
  resetCalibration();
  text('state', '已暂停');
  text('pause', '继续');
  $('pause').disabled = !started;
  syncStatus(
    manual ? '已暂停 · 音乐和音块已冻结，点击继续后重新校准' : message,
  );
  render();
  if (recognition && document.body.dataset.v2Ready === '1' &&
      document.body.dataset.v2Stage === 'play')
    document.dispatchEvent?.(new Event('rhythm-recovery'));
}
function sessionKey() {
  return mode + ':' + levelIndex;
}
function saveCurrentLevel(options = {}) {
  if (!started) return;
  pauseGame(undefined, options);
  savedSessions[sessionKey()] = {
    beat,
    score,
    combo,
    maxCombo,
    hits,
    total,
    elapsedMs,
    notes: chart?.snapshot(),
    duration: chart?.duration,
    timing: chart?.timing,
  };
}
function restoreLevel() {
  setCameraMinimized(false);
  renderHistory();
  cancelAnimationFrame(timer);
  runVersion++;
  launching = false;
  musicPlayer.pause();
  clearNotes();
  resetCalibration();
  manualPause = false;
  poseTarget = null;
  playerTracker.reset();
  autoStartEnabled = true;
  const v = savedSessions[sessionKey()];
  started = !!v;
  paused = !!v;
  if (v) {
    ({ beat, score, combo, hits, total, elapsedMs } = v);
    maxCombo = v.maxCombo ?? v.combo ?? 0;
    chart =
      isHandMode() || (usesSpecial() && specialTrack()?.notes)
        ? new (isHandMode() ? HandChartJudge : SpecialJudge)(v.notes, {
            duration: v.duration,
            tempo: sourceTempo,
            handKind: mode === 'handmove' ? 'move' : 'close',
          })
        : new NoteChart({
            pattern: currentPattern,
            tempo: sourceTempo,
            duration: v.duration,
            notes: v.notes,
            timing: v.timing,
          });
    chart.rate = practiceRate();
    text('state', '已暂停，进度已保存');
    text('pause', '继续');
    if (audioUrl) musicPlayer.currentTime = elapsedMs / 1000;
  } else {
    beat = score = combo = maxCombo = hits = total = elapsedMs = 0;
    chart = null;
    text('state', '准备就绪');
    text('pause', '暂停');
  }
  $('pause').disabled = !started;
  $('start').disabled = chartUnavailable();
  text(
    'start',
    chartUnavailable()
      ? ['balance', 'jump'].includes(mode)
        ? '专属音乐待导入'
        : '本关音频无声，等待更换'
      : started
        ? '重新开始 ↻'
        : '开始练习',
  );
  if (savedChartConflict())
    syncStatus(
      '已保存谱面与当前玩法不兼容，本局使用自动生成谱面；可点“编辑本关谱面”调整',
    );
  render();
}
function showMiss(note) {
  // Expiry runs after the input window, often during a later beat.
  // Keep a fresh hit visible and identify the missed lane otherwise.
  if (performance.now() - lastHitAt <= 200) return;
  showJudgement('MISS');
  const limb = isHandMode() ? '手' : '脚';
  const lane = note.type === 'jump' ? '双' : note.side === 'left' ? '左' : '右';
  const hint = '此前的' + lane + limb + '音块未命中 · 跟随下一拍';
  text('scoreFeedback', 'MISS · ' + hint);
  if (!poseIssue && !chart.active) syncStatus(hint);
}
function processMisses(time) {
  const missed = chart?.expire(time, scoringDifficulty()) || [];
  if (missed.length) {
    total += missed.length;
    combo = 0;
    showMiss(missed[missed.length - 1]);
  }
}
function finishGame() {
  clearHitSounds();
  if (!started) return;
  setCameraMinimized(false);
  elapsedMs = chart?.duration || 180000;
  // At fast speeds a late hit window may extend past the end of the song.
  processMisses(Infinity);
  started = false;
  paused = false;
  launching = false;
  autoStartEnabled = false;
  runVersion++;
  cancelAnimationFrame(timer);
  musicPlayer.pause();
  clearNotes();
  delete savedSessions[sessionKey()];
  text('state', '练习完成');
  showJudgement('结算完成');
  text('pause', '暂停');
  $('pause').disabled = true;
  lastResult = resultSummary({
    notes: chart?.snapshot() || [],
    score,
    maxCombo,
    previousBest: previousBestScore(),
    levelName: LEVELS[mode][levelIndex][0],
    difficulty: scoringDifficulty(),
  });
  recordHistory(lastResult);
  resultOpen = true;
  document.dispatchEvent?.(
    new CustomEvent('rhythm-result', { detail: lastResult }),
  );
  syncStatus(
    '练习完成 · 得分 ' +
      score +
      ' · 得分率 ' +
      (total ? Math.round((hits / total) * 100) : 0) +
      '%',
  );
  render();
}
function noteHue(note) {
  const colors = [0, 28, 50, 135, 215, 275];
  if (!colors.includes(note.colorHue))
    note.colorHue = colors[Math.floor(Math.random() * colors.length)];
  return note.colorHue;
}
function padLabel(side) {
  const lane = side === 'left' ? '左' : '右';
  if (mode === 'handmove') return lane + '侧触碰';
  return lane + (isHandMode() ? '手张掌' : '脚');
}

function showPadAction(side, prompt) {
  const pad = $(side);
  if ((pad.dataset.holdAction || '') === prompt) return;
  pad.dataset.holdAction = prompt;
  const hand = side === 'left' ? '左手' : '右手';
  pad.querySelector('small').textContent =
    prompt ? hand + prompt : padLabel(side);
}

function showHoldAction(el, note, time) {
  const moving = mode === 'handmove';
  const holding = note.state === 'holding';
  const tail = time >= note.end;
  let prompt = moving ? '划动' : '张掌';
  if (holding) {
    if (tail) prompt = moving ? '再划动' : '收掌';
    else if (moving) prompt = note.rest ? '保持不动' : '停住';
    else prompt = '保持张掌';
  }
  if (el.dataset.handPrompt === prompt) return;
  el.dataset.handPrompt = prompt;
  if (!holding) return;
  const hand = note.side === 'left' ? '左手' : '右手';
  const message = hand + ' · ' + prompt;
  syncStatus(message);
  if ($('judge').textContent === '开始手势') showJudgement('保持中');
  const feedback = moving ? '尾部达线后再划动' : '尾部达线后收掌';
  text('scoreFeedback', tail ? '尾部达线 · ' + message : feedback);
}
function drawNotes(time) {
  const track = $('track'),
    line = track.querySelector('.line');
  const target = line.offsetTop + line.offsetHeight / 2,
    height = 24;
  const prompts = {};
  const visible = chart.visible(time, scoringDifficulty()),
    visibleIds = new Set(visible.map((n) => n.id));
  for (const note of visible) {
    let el = noteElements.get(note.id);
    if (!el) {
      el = document.createElement('i');
      el.className =
        'note' +
        (note.side === 'right' ? ' r' : '') +
        (note.type === 'hold'
          ? ' hold'
          : note.type === 'jump'
            ? ' jump'
            : '');
      el.setAttribute('aria-hidden', 'true');
      el.dataset.noteId = note.id;
      $('notes').append(el);
      noteElements.set(note.id, el);
    }
    el.style.setProperty?.('--note-hue', String(noteHue(note)));
    const fraction = (time - (note.at - chart.lead)) / chart.lead;
    // Keep late notes in the judgement zone until the game resolves them.
    const lastTop = target - height / 2 + 6;
    const falling = -height + fraction * (target + height / 2);
    el.style.top = Math.min(lastTop, falling) + 'px';
    if (note.type === 'hold') {
      const tailFraction = (time - (note.end - chart.lead)) / chart.lead,
        tail = -height + tailFraction * (target + height / 2),
        head = -height + fraction * (target + height / 2);
      el.style.top = Math.min(lastTop, tail) + 'px';
      el.style.height =
        Math.max(0, Math.min(target + height / 2, head + height) - tail) +
        'px';
      el.classList.toggle('holding', note.state === 'holding');
      if (isHandMode()) {
        showHoldAction(el, note, time);
        if (note.state === 'holding') prompts[note.side] = el.dataset.handPrompt;
      }
      el.dataset.tailReady = String(
        isHandMode() && note.state === 'holding' && time >= note.end,
      );
      if (isHandMode() && note.state === 'holding' && time >= note.end) {
        el.style.top = target - height / 2 + 'px';
        el.style.height = height + 'px';
      }
    }
  }
  for (const side of ['left', 'right']) {
    showPadAction(side, prompts[side] || '');
    const next = nextLaneNote(chart.notes, side, time),
      glow = track.querySelector('.lane-glow.' + side);
    track.style.setProperty?.(
      '--lane-' + side + '-hue',
      String(next ? noteHue(next) : 50),
    );
    if (glow) {
      glow.style.opacity = next ? '1' : '0';
      glow.style.setProperty?.(
        '--lane-hue',
        String(next ? noteHue(next) : 50),
      );
    }
  }
  for (const [id, el] of noteElements)
    if (!visibleIds.has(id) && !el.classList.contains('hit')) {
      el.remove();
      noteElements.delete(id);
    }
}
function updateMusicAccent(time) {
  const now = performance.now();
  for (const note of chart?.notes || []) {
    if (!note.musicAccentSeen && note.at <= time) {
      note.musicAccentSeen = true;
      if (time - note.at < 100)
        musicAccent = {
          at: now,
          amount: note.state === 'hit' ? 0.02 : -0.02,
        };
    }
  }
  if (musicAccent) {
    const phase = (now - musicAccent.at) / 140;
    if (phase >= 1) {
      musicAccent = null;
      musicPlayer.volume = musicBaseVolume;
    } else
      musicPlayer.volume = Math.max(
        0,
        Math.min(
          1,
          musicBaseVolume *
            (1 +
              musicAccent.amount * Math.sin(Math.PI * Math.max(0, phase))),
        ),
      );
  } else musicPlayer.volume = musicBaseVolume;
}
const canAutoResume = () =>
  started &&
  paused &&
  !launching &&
  !manualPause &&
  !document.hidden &&
  !document.body.dataset.helpOpen &&
  (!document.body.dataset.v2Stage || document.body.dataset.v2Stage === 'play');

function pauseIfTrackingLost(now) {
  if (!started || paused || now - lastValidPoseAt < TRACKING_MS) return;
  saveCurrentLevel({ recognition: true });
  syncStatus(
    isHandMode()
      ? '双手识别中断 3 秒 · 已暂停，双手稳定入镜 3 秒后自动继续'
      : '取景中断 3 秒 · 已暂停，站稳并完整入镜 3 秒后自动继续',
  );
}

function resolveSpecial(time, pose) {
  for (const n of chart.update(time, pose, scoringDifficulty())) {
    if (n.state === 'hit') awardNote(n, n.side);
    else {
      total++;
      combo = 0;
      if (n.type !== 'hold') {
        showMiss(n);
      } else {
        showJudgement('MISS');
        const hint = mode === 'handmove'
          ? '划动后停住，尾部达线再划动'
          : isHandMode()
            ? '保持张掌，尾部达线后收掌'
            : '请保持抬脚直到尾部达线';
        text('scoreFeedback', '长条失败 · ' + hint);
        if (!poseIssue) syncStatus(hint);
      }
    }
  }
}

function frame() {
  // Covers missing landmarks as well as a stalled video or inference loop.
  pauseIfTrackingLost(performance.now());
  if (!started || paused || !chart) return;
  const time = timeNow();
  updateMusicAccent(time);
  if (chart instanceof SpecialJudge) {
    const sampledAt = specialPose.sampledAt ?? lastValidPoseAt;
    const fresh = performance.now() - sampledAt < 200;
    // Hand holds use fresh camera samples. Never replay a stale palm
    // across the head or tail just because another frame was drawn.
    if (!(chart instanceof HandChartJudge) || !fresh)
      resolveSpecial(time, fresh ? specialPose : { valid: false });
  }
  processMisses(time);
  drawNotes(time);
  // Audio time drives both note positions and the progress indicator.
  render(time);
  beat =
    chart.timing === 'audio-onsets'
      ? chart.notes.filter((n) => n.at <= time).length
      : Math.floor(time / chart.interval);
  text(
    'state',
    chart.timing === 'audio-onsets'
      ? '节奏点 ' + beat + ' / ' + chart.notes.length
      : '第 ' +
          Math.min(chart.notes.length, Math.max(0, beat - 1)) +
          ' / ' +
          chart.notes.length +
          ' 拍',
  );
  if (time >= chart.duration) {
    finishGame();
    return;
  }
  timer = requestAnimationFrame(frame);
}
function inputTime(eventAt) {
  // A lifted foot is confirmed on a later pose frame. On a phone whose pose
  // inference is slow, that wait plus inference can exceed 300 ms; capping it
  // there would judge the step later than it really happened (and can reject
  // it at Hard's boundary). Keep the correction up to the stepper's own
  // one-second tracking-reset budget, then bound stale inputs.
  const lag = Math.min(1000, Math.max(0, performance.now() - eventAt));
  return Math.max(0, timeNow() - lag * practiceRate());
}
function input(side, eventAt = performance.now(), gesture = {}) {
  if (!started || paused || launching || !chart) return;
  const now = performance.now();
  if (!isHandMode() && now - lastInputAt < 100) return;
  const time = gesture.target?.at ?? inputTime(eventAt);
  const note = chart.judge(side, time, scoringDifficulty(), {
    allowEarly: !isHandMode(),
    tapsOnly: true,
    gesture,
  });
  if (chart instanceof SpecialJudge && chart.active && !note) {
    if (isHandMode()) return;
    text('scoreFeedback', '正在保持 · 尾部达线后计分');
    syncStatus(
      '保持' +
        (chart.active.side === 'left' ? '左脚' : '右脚') +
        '抬起，直到长条尾部达线',
    );
    return;
  }
  if (!note) {
    if (mode === 'handmove') {
      syncStatus(
        '请移动手掌触碰画面对应侧 · 音块达线后命中，停住不自动得分',
      );
      return;
    }
    const nearest = chart.notes
      .filter((n) => n.state === 'pending')
      .sort((a, b) => Math.abs(a.at - time) - Math.abs(b.at - time))[0];
    if (side === 'jump') {
      syncStatus(
        '已识别双脚轻跳 · ' +
          (!nearest
            ? '请等待下一个音块'
            : nearest.type !== 'jump'
              ? '当前为普通踏步音块，请抬起对应脚'
              : '未命中连接块，请跟随音乐重音起跳'),
      );
      return;
    }
    if (isHandMode()) {
      const hand = side === 'left' ? '左手' : '右手';
      if (nearest?.type === 'jump')
        syncStatus('双侧音块 · 请同时张开双手');
      else if (nearest && nearest.side !== side)
        syncStatus('本拍请张开' + (nearest.side === 'left' ? '左手' : '右手'));
      else if (nearest && time < nearest.at)
        syncStatus(hand + '张掌偏早 · 请握拳，等音块达线再张掌');
      else syncStatus('请握拳准备下一拍');
      return;
    }
    const foot = side === 'left' ? '左脚' : '右脚';
    syncStatus(
      '已识别' +
        foot +
        '抬起 · ' +
        (!nearest
          ? '请等待下一个音块'
          : nearest.side !== side
            ? '本拍请抬' + (nearest.side === 'left' ? '左脚' : '右脚')
            : time < nearest.at
              ? '抬脚偏早，请等音块进入达线前 ' +
                hitWindow(difficulty) / 1000 +
                ' 秒范围'
              : '已超过达线后 ' +
                hitWindow(difficulty) / 1000 +
                ' 秒，请跟随下一个音块'),
    );
    return;
  }
  const lane = side === 'left' ? '左' : '右';
  let action = '已识别' + lane + '脚抬起 · 命中节拍';
  if (note.type === 'jump' || side === 'jump') {
    action = isHandMode() ? '双手同时命中' : '已识别双脚轻跳 · 命中节拍';
  } else if (mode === 'handmove') {
    action = '手掌移动命中' + lane + '侧音块';
  } else if (isHandMode()) {
    action = '已识别' + lane + '手张掌 · 命中节拍';
  }
  syncStatus(action + ' · ' + note.judgement);
  awardNote(note, note.type === 'jump' ? 'jump' : note.side || side);
}
function awardNote(note, side) {
  musicAccent = { at: performance.now(), amount: 0.02 };
  const now = performance.now();
  lastInputAt = now;
  lastHitAt = now;
  hits++;
  total++;
  combo++;
  maxCombo = Math.max(maxCombo, combo);
  score += Math.round((100 + combo * 5) * (1 + comboTier(combo).bonus));
  showJudgement(note.judgement);
  text(
    'scoreFeedback',
    (note.type === 'hold'
      ? '保持完成'
      : note.type === 'jump'
        ? (isHandMode() ? '双手同时命中' : '双脚跳跃完成')
        : mode === 'handmove'
          ? '移动命中'
          : isHandMode()
            ? '张掌命中'
            : '抬脚命中') +
      ' · ' +
      note.judgement +
      ' · 连击 ' +
      combo,
  );
  hitSound();
  document.dispatchEvent?.(
    Object.assign(new Event('rhythm-note-hit'), {
      detail: {
        side,
        combo,
        noteId: note.id,
        hue: noteHue(note),
        type: note.type || 'normal',
        judgement: note.judgement,
      },
    }),
  );
  if (note.type === 'hold' && isHandMode())
    syncStatus((side === 'left' ? '左手' : '右手') + ' · 长条完成');
  const el = noteElements.get(note.id);
  if (el) {
    el.classList.add('hit');
    setTimeout(() => {
      el.remove();
      if (noteElements.get(note.id) === el) noteElements.delete(note.id);
    }, 160);
  }
  for (const key of side === 'jump' ? ['left', 'right'] : [side]) {
    const pad = $(key);
    pad.classList.add('scored');
    setTimeout(() => pad.classList.remove('scored'), 180);
  }
  render(timeNow());
}
async function run() {
  const version = runVersion;
  launching = true;
  try {
    unlockAudio();
    if (audioUrl) {
      musicPlayer.currentTime = elapsedMs / 1000;
      setPracticeRate(musicPlayer, practiceRate());
      await musicPlayer.play();
    }
    if (version !== runVersion || !started) {
      if (paused || !started) musicPlayer.pause();
      return;
    }
    if (chart instanceof HandChartJudge)
      chart.resumeHold(elapsedMs, scoringDifficulty());
    else if (chart instanceof SpecialJudge && chart.active)
      chart.resumeHold(elapsedMs);
    clockStartedAt = performance.now();
    paused = false;
    launching = false;
    stepper.resetTracking();
    lastInputAt = -Infinity;
    text('pause', '暂停');
    $('pause').disabled = false;
    showJudgement(isHandMode() ? '开始手势' : '开始踏步');
    syncStatus(
      mode === 'handmove'
        ? '普通块移动触碰 · 长条用对应手划动、停住，尾部达线再划动'
        : isHandMode()
          ? '普通块握拳后张掌 · 长条用对应手张掌保持，尾部达线收掌'
          : chart instanceof SpecialJudge && chart.active
            ? '请重新抬起' +
              (chart.active.side === 'left' ? '左脚' : '右脚') +
              '，保持至长条尾部达线'
            : usesSpecial()
              ? mode === 'balance'
                ? '普通块抬脚 · 长条保持抬脚至尾部达线'
                : mode === 'jump'
                  ? '普通块抬脚 · 双脚连接块轻跳一次'
                  : '普通块抬脚 · 长条保持抬脚 · 双脚连接块轻跳一次'
              : '抬脚即完成对应音块',
    );
    frame();
  } catch {
    if (version === runVersion) {
      launching = false;
      pauseGame(undefined, { manual: true });
      syncStatus('音乐未能播放，请点击继续或检查音乐文件');
    }
  }
}
// The guide or the recovery calibration already checked three seconds.
function enterPlay() {
  if (
    launching ||
    chartUnavailable() ||
    document.hidden ||
    document.body.dataset.helpOpen ||
    (document.body.dataset.v2Stage && document.body.dataset.v2Stage !== 'play')
  )
    return;
  document.dispatchEvent?.(new Event('rhythm-flow-play'));
  setCameraMinimized(true);
  document.body.dataset.handPaused = 'false';
  paused = true;
  musicPlayer.pause();
  cancelAnimationFrame(timer);
  $('pause').disabled = false;
  return run();
}
function start() {
  if (
    document.body.dataset.v2Stage &&
    document.body.dataset.v2Stage !== 'play'
  )
    return;
  if (
    document.body.dataset.flowScreen &&
    (!['setup', 'play'].includes(document.body.dataset.flowScreen) ||
      (isHandMode() && !flowConfirmed))
  )
    return;
  if (editorOpen) return;
  dismissResults();
  unlockAudio();
  autoStartEnabled = true;
  manualPause = false;
  if (chartUnavailable()) {
    autoStartEnabled = false;
    syncStatus(
      savedEditorChart() && !validateChart(savedEditorChart()).ok
        ? '本关谱面不符合当前玩法规则，请打开编辑器调整'
        : ['balance', 'jump'].includes(mode)
          ? '本关专属音乐待导入，尚未开放试玩'
          : '本关音乐文件为静音，无法生成音乐节奏音块，请先更换可播放的音乐文件',
    );
    return;
  }
  if (mode === 'custom' && (!customTrack.url || customTrack.analyzing)) {
    text(
      'status',
      customTrack.analyzing
        ? '正在分析音乐，请稍候'
        : '请先导入本地音乐，再完成取景校准',
    );
    return;
  }
  if (
    !cameraStream ||
    !(isHandMode() ? handStableSince !== null : poseLandmarker) ||
    !calibrationReady
  ) {
    syncStatus(readinessMessage());
    return;
  }
  cancelAnimationFrame(timer);
  runVersion++;
  musicPlayer.pause();
  if (audioUrl) {
    if (musicPlayer.getAttribute('src') !== audioUrl)
      musicPlayer.src = audioUrl;
    musicPlayer.currentTime = 0;
  }
  const duration =
    usesSpecial() && specialTrack()
      ? specialTrack().duration
      : currentAudioChart()
        ? Math.min(
            currentAudioChart().durationMs,
            Number.isFinite(musicPlayer.duration)
              ? musicPlayer.duration * 1000
              : currentAudioChart().durationMs,
          )
        : audioUrl && Number.isFinite(musicPlayer.duration)
          ? musicPlayer.duration * 1000
          : 180000;
  chart = createCurrentChart(duration);
  chart.rate = practiceRate();
  started = true;
  paused = true;
  beat = score = combo = maxCombo = hits = total = elapsedMs = 0;
  lastInputAt = -Infinity;
  clearNotes();
  text('start', '重新开始 ↻');
  render();
  return enterPlay();
}
function populateLevels() {
  const collection = handCollections[mode];
  const offset = collection === 'minzheng' ? LEVELS.daily.length : 0;
  const select = $('level');
  select.replaceChildren();
  LEVELS[mode].forEach((item, i) => {
    if (!item) return;
    if (collection && (i < offset || i >= offset + LEVELS[collection].length))
      return;
    const option = document.createElement('option');
    option.value = i;
    option.textContent = String(i - offset + 1).padStart(2, '0') + ' · ' + item[0];
    select.append(option);
  });
  levelIndex = offset || Math.max(0, LEVELS[mode].findIndex(Boolean));
  select.value = levelIndex;
  applyLevel();
}
function applyLevel() {
  let songHash = 0;
  for (const c of specialTrack()?.musicId ||
    (['handdance', 'handmove'].includes(mode)
      ? handSongs[levelIndex][0]
      : LEVELS[mode][levelIndex][0]))
    songHash = (Math.imul(songHash, 31) + c.charCodeAt(0)) >>> 0;
  document.body.dataset.songHue = String(songHash % 360);
  document.body.style.setProperty?.('--song-hue', String(songHash % 360));
  document.body.dataset.activeMode = mode;
  document.body.dataset.collection = handCollections[mode] || mode;
  document.body.dataset.inputMode = isHandMode() ? 'hand' : 'step';
  for (const side of ['left', 'right'])
    $(side).innerHTML =
      (side === 'left' ? '←' : '→') +
      '<small>' +
      padLabel(side) +
      '</small>';
  if (mode === 'custom') {
    const track = specialTrack();
    if (track) $('customInputMode').value = track.inputMode || 'step';
    Object.assign(customTrack, {
      url: track?.url || null,
      name: track?.name || '未导入音乐',
      tempo: track?.tempo || 82,
      analyzing: specialImportsPending.has(sessionKey()),
      analysisFailed: false,
    });
  }
  const item = LEVELS[mode][levelIndex],
    cfg = PATTERNS[mode][levelIndex] || PATTERNS[mode][0];
  const original = specialTrack()?.tempo ?? item[1];
  sourceTempo =
    Number.isInteger(original) && original >= MIN_BPM && original <= MAX_BPM
      ? original
      : 82;
  tempo = tempoPrefs.read(sessionKey(), editorMusicId(), sourceTempo);
  currentPattern = cfg.p;
  currentTone = cfg.tone;
  currentAccent = cfg.accent;
  const title = mode === 'custom' ? customTrack.name : item[0],
    caption = document.createElement('small');
  caption.textContent =
    mode === 'custom'
      ? '本地音乐 · 自定义节奏'
      : '内置练习 · ' + String($('level').selectedIndex + 1).padStart(2, '0');
  $('song').replaceChildren(document.createTextNode(title), caption);
  text(
    'intro',
    mode === 'balance'
      ? '跟随旋律，稳稳保持每一次抬脚。'
      : mode === 'jump'
        ? '跟随重音，轻轻跃起。'
        : mode === 'custom'
          ? isHandMode()
            ? '普通块握拳后张掌。长条头部达线时张掌，保持到尾部达线后收掌'
            : '跟随音乐，左右交替抬脚；长条保持对应脚抬起'
          : item[2],
  );
  const category = {
    daily: '日常游玩',
    balance: '平衡练习',
    jump: '弹跳练习',
    handmove: '手势移动',
    handdance: '手势张合',
    custom: '自定义音乐',
    minzheng: '闽筝曲',
  };
  const prefix = category[mode] + ' · ';
  text('label', title.startsWith(prefix) ? title : prefix + title);
  const trackId = mode === 'minzheng' ? levelIndex + 11 : levelIndex + 1;
  musicPlayer.dataset.level = [
    'daily',
    'minzheng',
    'handdance',
    'handmove',
  ].includes(mode)
    ? String(trackId)
    : '0';
  audioUrl = ['balance', 'jump'].includes(mode)
    ? specialTrack()?.url || null
    : mode === 'custom'
      ? customTrack.url
      : (globalThis.RHYTHM_AUDIO?.[trackId] ??
        './audio/level-' + trackId + '.mp3');
  if (audioUrl) musicPlayer.src = audioUrl;
  else {
    musicPlayer.removeAttribute('src');
    musicPlayer.load();
  }
  musicPlayer.loop = false;
  musicPlayer.dataset.durationMs = String(
    specialTrack()?.duration || currentAudioChart()?.durationMs || 0,
  );
  refreshTempo();
  $('customControls').hidden = !usesSpecial();
  $('level').closest('label').hidden = false;
}
document.addEventListener('rhythm-hand-collection', ({ detail }) => {
  if (editorOpen || !handCollections[mode] || handCollections[mode] === detail)
    return;
  if (detail !== 'daily' && detail !== 'minzheng') return;
  flowConfirmed = false;
  saveCurrentLevel();
  musicPlayer.pause();
  handCollections[mode] = detail;
  populateLevels();
  restoreLevel();
  renderHistory();
  autoStartEnabled = false;
  manualPause = true;
  syncStatus('已切换曲库，点击开始练习进入取景与热身');
});
$('level').onchange = (e) => {
  if (editorOpen) {
    e.target.value = String(levelIndex);
    syncStatus('请先保存并关闭谱面编辑器');
    return;
  }
  flowConfirmed = false;
  saveCurrentLevel();
  levelIndex = Number(e.target.value);
  applyLevel();
  restoreLevel();
  renderHistory();
  if (cameraStream) {
    if (isHandMode()) cancelAnimationFrame(poseAnimation);
    else void loadPose();
  }
  autoStartEnabled = false;
  manualPause = true;
  syncStatus('已切换关卡，点击开始练习进入取景与热身');
};
$('start').onclick = () => {
  flowConfirmed = true;
  start();
};
$('left').onclick = () => {
  unlockAudio();
  input('left');
};
$('right').onclick = () => {
  unlockAudio();
  input('right');
};
$('pause').onclick = () => {
  if (!started) return;
  if (!paused || launching)
    pauseGame(undefined, { manual: true });
  else {
    if (document.body.dataset.v2Ready === '1' &&
        document.body.dataset.v2Stage === 'play') {
      document.dispatchEvent?.(new Event('rhythm-recovery'));
      return;
    }
    manualPause = false;
    flowConfirmed = true;
    resetCalibration();
    syncStatus('请保持双髋、双踝和双脚完整入镜，重新稳定识别 3 秒后继续');
  }
};
$('exitPlay').onclick = () => {
  if (!started) return;
  document.dispatchEvent(
    new CustomEvent('rhythm-flow-navigate', { detail: 'setup' }),
  );
  autoStartEnabled = false;
  manualPause = true;
  syncStatus('已退出本局，请选择板块和关卡后点击开始练习');
};
document.addEventListener('keydown', (e) => {
  if (
    e.code === 'Space' &&
    started &&
    (!document.body.dataset.v2Stage ||
      (document.body.dataset.v2Stage === 'play' &&
        !document.body.dataset.helpOpen)) &&
    !e.target.closest('input,select,textarea,button')
  ) {
    e.preventDefault();
    $('pause').click();
  }
});
$('difficulty').onchange = (e) => {
  difficulty = e.target.value;
};

function refreshTempo() {
  const range = $('tempo');
  range.min = MIN_BPM;
  range.max = MAX_BPM;
  range.value = tempo;
  range.disabled = !audioUrl;
  $('tempoField').disabled = range.disabled;
  $('tempoField').value = tempo;
  range.setAttribute('aria-valuetext', tempo + ' BPM');
  const percent = ((tempo - MIN_BPM) / (MAX_BPM - MIN_BPM)) * 100;
  range.style.setProperty?.('--tempo-fill', percent + '%');
  $('tempoReset').disabled = !audioUrl || tempo === sourceTempo;
  $('tempoReset').title = '恢复原速 ' + sourceTempo + ' BPM';
  setPracticeRate(musicPlayer, practiceRate());
  text('tempoValue', tempo + ' BPM');
}

function changeTempo(value) {
  if (editorOpen || $('tempo').disabled || !Number.isFinite(value)) {
    refreshTempo();
    return;
  }
  const bpm = Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(value)));
  if (bpm === tempo) {
    $('tempoField').value = tempo;
    return;
  }
  if (started && (!paused || launching)) saveCurrentLevel({ manual: true });
  tempo = bpm;
  if (chart) chart.rate = practiceRate();
  refreshTempo();
  if (!tempoPrefs.set(sessionKey(), editorMusicId(), tempo, sourceTempo))
    syncStatus('节拍速度已调整，当前浏览器无法保存偏好');
}
$('tempo').oninput = (event) => changeTempo(Number(event.target.value));
$('tempoField').onfocus = (event) => event.target.select();
$('tempoField').oninput = (event) => {
  const value = event.target.valueAsNumber;
  if (Number.isInteger(value) && value >= MIN_BPM && value <= MAX_BPM)
    changeTempo(value);
};
$('tempoField').onblur = (event) => changeTempo(event.target.valueAsNumber);
$('tempoField').onkeydown = (event) => {
  if (event.key === 'Enter') event.target.blur();
};
$('tempoReset').onclick = () => changeTempo(sourceTempo);
document.querySelectorAll('nav button').forEach(
  (button) =>
    (button.onclick = () => {
      if (editorOpen) {
        syncStatus('请先保存并关闭谱面编辑器');
        return;
      }
      if (mode === button.dataset.mode) return;
      flowConfirmed = false;
      saveCurrentLevel();
      musicPlayer.pause();
      mode = button.dataset.mode;
      document.querySelectorAll('nav button').forEach((el) => {
        el.classList.toggle('selected', el === button);
        el.setAttribute('aria-pressed', String(el === button));
      });
      document.body.classList.toggle('culture', mode === 'minzheng');
      $('title').innerHTML = isHandMode()
        ? '让双手<br>与节奏共舞。'
        : mode === 'custom'
          ? '你的音乐<br>你的节奏。'
          : mode === 'minzheng'
            ? '听见闽筝<br>轻松踏出节奏。'
            : '让每一步<br>都有回响。';
      populateLevels();
      restoreLevel();
      renderHistory();
      if (cameraStream) {
        if (isHandMode()) cancelAnimationFrame(poseAnimation);
        else void loadPose();
      }
      text(
        'status',
        mode === 'custom' && !customTrack.url
          ? '请导入本地音乐，创建自定义练习'
          : '请完成取景校准后开始或继续练习',
      );
      // A manual mode switch must not auto-start the game; otherwise
      // the play layout hides the mode bar after the first switch.
      suppressSetupAutoStart = true;
      autoStartEnabled = false;
      manualPause = true;
      syncStatus('已切换板块，点击开始练习进入取景与热身');
    }),
);
$('fullscreen').onclick = () =>
  document.documentElement.requestFullscreen?.();

$('audio').onchange = async (e) => {
  if (editorOpen) {
    e.target.value = '';
    syncStatus('请先保存并关闭谱面编辑器，再更换音乐');
    return;
  }
  const file = e.target.files?.[0];
  if (!file || !usesSpecial()) return;
  if (mode !== 'custom') {
    await importSpecialMusic(file);
    e.target.value = '';
    return;
  }
  saveCurrentLevel();
  started = false;
  paused = false;
  flowConfirmed = false;
  musicPlayer.pause();
  const customSlots = [...importedSpecial.keys()].filter((slot) =>
    /^custom:\d+$/.test(slot),
  );
  if (
    LEVELS.custom.length !== customSlots.length ||
    customSlots.some((slot) => !LEVELS.custom[Number(slot.slice(7))])
  ) {
    const records = (await listLocalMusic()).filter((record) =>
      /^custom:\d+$/.test(record.slot),
    );
    await compactCustomLevels(-1, records);
  }
  const hasTracks = [...importedSpecial.keys()].some((slot) =>
    /^custom:\d+$/.test(slot),
  );
  const index = hasTracks ? LEVELS.custom.length : 0;
  levelIndex = index;
  LEVELS.custom[index] = [file.name, 82, '跟随音乐起音，左右交替踏步'];
  PATTERNS.custom[index] = PATTERNS.custom[0];
  const select = $('level');
  select.replaceChildren();
  LEVELS.custom.forEach((row, i) => {
    if (!row) return;
    const option = document.createElement('option');
    option.value = i;
    option.textContent = String(i + 1).padStart(2, '0') + ' · ' + row[0];
    select.append(option);
  });
  select.value = index;
  applyLevel();
  restoreLevel();
  await importSpecialMusic(file);
  autoStartEnabled = false;
  e.target.value = '';
};
async function importSpecialMusic(
  file,
  { refresh = true, holdOption, inputOption } = {},
) {
  const key = mode + ':' + levelIndex,
    selectedMode = mode,
    allowHolds =
      mode === 'custom' && (holdOption ?? !!$('customLongNotes').checked),
    inputMode =
      mode === 'custom'
        ? inputOption ||
          ($('customInputMode').value === 'hand' ? 'hand' : 'step')
        : 'step',
    revision = (specialRevisions.get(key) || 0) + 1;
  specialRevisions.set(key, revision);
  specialImportsPending.add(key);
  saveCurrentLevel();
  musicPlayer.pause();
  $('start').disabled = true;
  try {
    if (file.size > 40 * 1024 * 1024)
      throw Error('音乐文件超过40MB，请压缩后导入');
    audioContext ??= new AudioContext();
    syncStatus('正在分析音乐起音与持续段…');
    const fileBytes = await file.arrayBuffer();
    const digestBytes = fileBytes.slice(0);
    const decoded = await audioContext.decodeAudioData(fileBytes),
      duration = Math.min(180000, decoded.duration * 1000);
    const estimatedTempo = estimateTempo(
      decoded.getChannelData(0),
      decoded.sampleRate,
    );
    if (estimatedTempo && selectedMode === 'custom')
      LEVELS.custom[Number(key.split(':')[1])][1] = estimatedTempo;
    const notes = analyzeSpecialAudio(
      Array.from({ length: decoded.numberOfChannels }, (_, i) =>
        decoded.getChannelData(i),
      ),
      decoded.sampleRate,
      { mode: selectedMode, durationMs: duration, allowHolds, inputMode },
    );
    if (!notes.length) throw Error('没有检测到可用起音，请更换音乐');
    const musicId =
      'local:' +
      Array.from(
        new Uint8Array(await crypto.subtle.digest('SHA-256', digestBytes)),
        (b) => b.toString(16).padStart(2, '0'),
      ).join('');
    if (specialRevisions.get(key) !== revision) return;
    const old = importedSpecial.get(key);
    if (old?.url) URL.revokeObjectURL(old.url);
    importedSpecial.set(key, {
      url: URL.createObjectURL(file),
      notes,
      duration,
      tempo: estimatedTempo || 82,
      name: file.name,
      musicId,
      inputMode,
      storageWarning: '',
    });
    try {
      await saveLocalMusic({
        slot: key,
        blob: file,
        ...importedSpecial.get(key),
        url: undefined,
      });
    } catch (storageError) {
      importedSpecial.get(key).storageWarning =
        '音乐可临时使用，但本地保存失败：' + storageError.message;
      syncStatus(importedSpecial.get(key).storageWarning);
    }
    if (specialRevisions.get(key) !== revision) return;
    specialImportsPending.delete(key);
    delete savedSessions[key];
    if (refresh && key === mode + ':' + levelIndex) {
      started = false;
      paused = false;
      applyLevel();
      restoreLevel();
      syncStatus(
        importedSpecial.get(key).storageWarning ||
          '音乐已导入 · ' +
            notes.length +
            '个事件 · ' +
            (notes.filter((n) => n.type === 'hold').length
              ? notes.filter((n) => n.type === 'hold').length + '个长条'
              : allowHolds
                ? '未检测到可靠持续音，保留普通音块'
                : '普通谱面') +
            '，请完成取景校准',
      );
    }
  } catch (error) {
    if (specialRevisions.get(key) === revision) {
      specialImportsPending.delete(key);
      if (selectedMode === 'custom') {
        const old = importedSpecial.get(key);
        if (old?.url) URL.revokeObjectURL(old.url);
        importedSpecial.delete(key);
        customTrack.analysisFailed = true;
      }
      if (key === mode + ':' + levelIndex) {
        autoStartEnabled = false;
        manualPause = true;
        $('start').disabled = chartUnavailable();
        syncStatus(
          '音乐分析失败：' +
            error.message +
            (selectedMode !== 'custom' && specialTrack()
              ? ' · 已保留原音乐与进度，请手动继续'
              : ''),
        );
      }
    }
  }
}
musicPlayer.addEventListener('play', () => {
  if (paused && !launching) musicPlayer.pause();
});
musicPlayer.addEventListener('ended', () => {
  if (started && !paused) finishGame();
});
populateLevels();
renderHistory();
render();

$('camera').onclick = async () => {
  unlockAudio();
  if (cameraStream) {
    if (started) saveCurrentLevel();
    cameraStream.getTracks().forEach((track) => track.stop());
    cameraStream = null;
    cancelAnimationFrame(poseAnimation);
    resetCalibration();
    cameraVideo.srcObject = null;
    cameraCard.classList.remove('active');
    setCameraMinimized(false);
    text('camera', '开启摄像头');
    syncStatus('摄像头已关闭');
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    cameraCard.classList.add('active');
    syncStatus('当前浏览器不支持摄像头访问');
    return;
  }
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: 'user',
        width: { ideal: 640 },
        height: { ideal: 480 },
        aspectRatio: { ideal: 4 / 3 },
        resizeMode: 'none',
        frameRate: { ideal: 30, max: 30 },
      },
      audio: false,
    });
    resetCalibration();
    poseTarget = null;
    playerTracker.reset();
    manualPause = false;
    autoStartEnabled = true;
    lastVideoTime = -1;
    cameraVideo.srcObject = cameraStream;
    await cameraVideo.play();
    cameraCard.classList.add('active');
    text('camera', '关闭摄像头');
    if (isHandMode()) {
      $('poseDiagnostics').textContent =
        inputModeName() + ' · 使用独立手部模型';
      if (!guiding()) syncStatus('摄像头已开启，请让双手完整入镜');
    } else {
      $('poseDiagnostics').textContent = '正在加载姿态模型';
      syncStatus('摄像头已开启 · 正在加载姿态模型');
      await loadPose();
    }
  } catch (e) {
    cameraCard.classList.add('active');
    syncStatus(
      e.name === 'NotAllowedError'
        ? '摄像头权限被拒绝，请在浏览器设置中允许访问'
        : '摄像头启动失败，请检查设备连接',
    );
  }
};
let poseLoading = null;
let poseAttempts = 0;
async function loadPose(retry = false) {
  if (poseLoading && !retry) return;
  poseLoading?.abort();
  const request = new AbortController();
  poseLoading = request;
  const active = () =>
    poseLoading === request && cameraStream && !isHandMode();
  try {
    if (!poseLandmarker) {
      syncStatus('正在加载姿态识别，请稍候');
      const loaded = await loadVision('pose', {
        signal: request.signal,
        retry: poseAttempts++,
        onFallback() {
          if (active()) syncStatus('正在联网加载姿态识别，请稍候');
        },
      });
      if (poseLoading !== request) {
        loaded.close?.();
        return;
      }
      poseLandmarker = loaded;
    }
    if (!cameraStream || isHandMode()) return;
    syncStatus('姿态识别已加载 · 请保持双髋、双踝和双脚完整入镜');
    cancelAnimationFrame(poseAnimation);
    trackPose();
  } catch (e) {
    if (!active()) return;
    syncStatus('姿态模型加载失败，请检查网络或游戏文件，点击“重新取景”');
    console.warn('Pose model load failed', e);
  } finally {
    if (poseLoading === request) poseLoading = null;
  }
}
function calibrateStanding(points, feature, now) {
  const wasReady = calibrationReady;
  const state = standingCalibrator.sample(feature, now);
  calibrationReady = state.ready;
  if (!state.ready) {
    syncStatus(
      canAutoResume() && !state.moving
        ? '已暂停 · 站稳 ' + state.remaining + ' 秒后自动继续'
        : state.moving
        ? '检测到站立移动，请站稳后继续校准'
        : '已识别双髋、双踝和双脚 · 稳定校准还需 ' +
            state.remaining +
            ' 秒',
    );
    return;
  }
  if (!wasReady || !stepper.baseline) {
    if (!stepper.calibrate(points)) {
      calibrationReady = false;
      return;
    }
    syncStatus('取景稳定 · 站立校准完成');
  }
  if (
    document.body.dataset.v2Stage &&
    document.body.dataset.v2Stage !== 'play'
  )
    return;
  if (started && paused) {
    if (canAutoResume()) enterPlay();
    else if (manualPause)
      syncStatus('取景稳定 · 站立校准完成，已暂停，请在帮助与暂停中继续');
  } else if (
    !started &&
    autoStartEnabled &&
    (mode !== 'custom' || (customTrack.url && !customTrack.analyzing))
  )
    start();
}
function trackPose() {
  if (document.hidden) {
    if (cameraStream) poseAnimation = requestAnimationFrame(trackPose);
    return;
  }
  if (isHandMode()) {
    poseAnimation = requestAnimationFrame(trackPose);
    return;
  }
  if (!poseLandmarker || !cameraStream) return;
  const now = performance.now();
  try {
    if (
      cameraVideo.readyState < 2 ||
      cameraVideo.currentTime === lastVideoTime ||
      now - lastInferenceAt < 32
    )
      return;
    lastVideoTime = cameraVideo.currentTime;
    lastInferenceAt = now;
    const viewport = $('cameraViewport');
    if (viewport && cameraVideo.videoWidth && cameraVideo.videoHeight)
      viewport.style.aspectRatio =
        cameraVideo.videoWidth + '/' + cameraVideo.videoHeight;
    const c = $('poseCanvas');
    if (c.width !== cameraVideo.videoWidth)
      c.width = cameraVideo.videoWidth;
    if (c.height !== cameraVideo.videoHeight)
      c.height = cameraVideo.videoHeight;
    const inferenceStart = performance.now();
    const ctx = c.getContext('2d'),
      result = poseLandmarker.detectForVideo(cameraVideo, now);
    const inferenceMs = performance.now() - inferenceStart,
      rawCount = result.landmarks?.length || 0;
    const selected = playerTracker.update(result.landmarks || [], now, {
        active: started && !paused,
      }),
      points = selected.points;
    poseTarget = selected.target;
    if (selected.changed) {
      resetCalibration();
      warmFrame(false);
    }
    ctx.clearRect(0, 0, c.width, c.height);
    for (const i of [23, 24, 25, 26, 27, 28, 29, 30, 31, 32]) {
      const p = points[i];
      if (p && (p.visibility ?? 1) >= 0.25) {
        ctx.fillStyle = i >= 27 ? '#ffbf70' : '#97ffe3';
        ctx.beginPath();
        ctx.arc(
          p.x * c.width,
          p.y * c.height,
          i >= 27 ? 6 : 7,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
    }
    const framing = inspectPose(points, { tracking: started && !paused }),
      feature = framing.features;
    const feedback = framingFeedback(points, framing);
    showFramingFeedback(feedback);
    $('poseDiagnostics').textContent =
      '模型 ' +
      rawCount +
      ' 人 · 选中 ' +
      (points.length ? '1' : '0') +
      ' · ' +
      (selected.locked ? '已锁定' : '定位中') +
      ' · ' +
      c.width +
      '×' +
      c.height +
      ' · ' +
      Math.round(inferenceMs) +
      ' ms' +
      (started && !paused
        ? ' · ' +
          (stepper.needGround
            ? '请先双脚落地'
            : stepper.raised.every(Boolean)
              ? '等待双脚落地'
              : stepper.raised[0]
                ? '等待左脚落地'
                : stepper.raised[1]
                  ? '等待右脚落地'
                  : '可抬脚得分')
        : '');
    pauseIfTrackingLost(now);
    if (feature) {
      if (poseIssue && started && !paused)
        syncStatus('下半身取景已恢复 · 请跟随节拍左右踏步');
      poseIssue = '';
      if (selected.locked) lastValidPoseAt = now;
      if ((!started || paused) && !launching) {
        if (selected.locked) {
          // Keep the calibrated floor fixed while the player lifts a foot.
          if (!guiding() || !calibrationReady)
            calibrateStanding(points, feature, now);
          if (guiding()) {
            const actions = calibrationReady
              ? stepper.update(points, now)
              : [];
            warmFrame(
              calibrationReady && !stepper.needGround,
              actions,
              '',
              true,
            );
          }
        } else {
          syncStatus(
            '正在确认站立人体目标 · 请保持双髋、双踝和双脚清晰入镜',
          );
          if (guiding()) {
            resetCalibration();
            warmFrame(false);
          }
        }
      } else if (started && !paused) {
        const stepEvents = stepper.update(points, now);
        if (chart instanceof SpecialJudge) {
          const base = stepper.baseline,
            scale = base?.scale || 1;
          specialPose = {
            valid: true,
            left: stepper.raised[0],
            right: stepper.raised[1],
          };
          const jump = jumpDetector.update(
            {
              valid: true,
              leftFootRise: base?.footContactY
                ? (base.footContactY[0] - feature.footContactY[0]) / scale
                : 0,
              rightFootRise: base?.footContactY
                ? (base.footContactY[1] - feature.footContactY[1]) / scale
                : 0,
            },
            now,
          );
          if (jump) input('jump', jump.at);
          else for (const event of stepEvents) input(event.side, event.at);
        } else for (const event of stepEvents) input(event.side, event.at);
        if (stepper.needGround) {
          groundRecoverySince ??= now;
          if (now - groundRecoverySince >= TRACKING_MS) {
            saveCurrentLevel({ recognition: true });
            syncStatus(
              '踏步检测等待落地超过 3 秒 · 已暂停，双脚落地站稳 3 秒后自动继续',
            );
          }
        } else groundRecoverySince = null;
      }
    } else {
      specialPose = { valid: false, left: false, right: false };
      jumpDetector.update({ valid: false }, now);
      standingCalibrator.reset();
      poseIssue = !points.length
        ? poseFailureMessage(rawCount, !!poseTarget)
        : feedback.message;
      syncStatus(
        canAutoResume() ? '已暂停 · ' + poseIssue + ' · 稳定 3 秒后自动继续' : poseIssue,
      );
      if (!started || paused) calibrationReady = false;
      warmFrame(false);
      stepper.missing(now);
    }
  } catch (e) {
    console.warn('Pose frame failed', e);
    if (!started || paused) {
      resetCalibration();
      warmFrame(false);
    }
    pauseIfTrackingLost(now);
    poseIssue =
      '识别程序暂时中断，无法判断下半身关键点。请关闭并重新开启摄像头；若仍失败，请刷新页面。';
    syncStatus(poseIssue);
  } finally {
    if (cameraStream) poseAnimation = requestAnimationFrame(trackPose);
  }
}
$('reacquirePlayer').onclick = () => {
  if (started && !paused)
    saveCurrentLevel({ recognition: true });
  playerTracker.reset();
  poseTarget = null;
  resetCalibration();
  syncStatus('已重置目标 · 请居中站立，系统将重新识别人并校准');
};
// Camera movement and whole-panel resizing are owned by camera-panel.js.

const framingChecklist = document.createElement('div');
framingChecklist.className = 'framing-checklist';
framingChecklist.setAttribute('aria-label', '下半身取景检查');
cameraCard.append(framingChecklist);
function showFramingFeedback(feedback) {
  const key = feedback.parts.map((p) => p.name + ':' + p.reason).join('|');
  if (framingChecklist.dataset.state === key) return;
  framingChecklist.dataset.state = key;
  framingChecklist.replaceChildren();
  for (const part of feedback.parts) {
    const item = document.createElement('span');
    item.className = part.ok ? 'framing-part ok' : 'framing-part missing';
    item.textContent =
      (part.ok ? '✓ ' : '! ') + part.name + ' · ' + part.reason;
    framingChecklist.append(item);
  }
}
let readinessWaitSince = 0;
const readinessNotice = $('readinessNotice');
setInterval(() => {
  const waiting = !!cameraStream && !!poseIssue;
  if (!waiting) {
    readinessWaitSince = 0;
    readinessNotice.hidden = true;
    return;
  }
  readinessNotice.textContent = poseIssue;
  if (!readinessWaitSince) readinessWaitSince = performance.now();
  readinessNotice.hidden = false;
}, 200);

// The editor requires two seconds after the last note, including a hold tail.
// Never trim a user's saved chart or change the live game's note timing.
function editorEvents(candidate, saved) {
  const notes = candidate.snapshot();
  if (saved) return notes;
  return notes.filter((n) => (n.end ?? n.at) < candidate.duration - 2000);
}
let editorSelection = null;
const editor = mountChartEditor({
  host: document.querySelector('main'),
  getSource({ automatic = false } = {}) {
    editorSelection = { mode, index: levelIndex, musicId: editorMusicId() };
    const duration =
      specialTrack()?.duration ||
      currentAudioChart()?.durationMs ||
      (Number.isFinite(musicPlayer.duration)
        ? musicPlayer.duration * 1000
        : 180000);
    const saved = automatic ? null : savedEditorChart(),
      candidate = saved
        ? { duration: saved.duration, snapshot: () => saved.events }
        : createCurrentChart(duration, { automatic });
    return {
      musicId: editorMusicId(),
      title: LEVELS[mode][levelIndex][0],
      mode,
      inputMode: isHandMode() ? 'hand' : 'step',
      duration: candidate.duration,
      events: editorEvents(candidate, saved),
      url: audioUrl,
      playbackRate: practiceRate(),
      practiceBpm: tempo,
    };
  },
  onSave() {
    if (editorSelection) {
      mode = editorSelection.mode;
      levelIndex = editorSelection.index;
      $('level').value = String(levelIndex);
      applyLevel();
    }
    delete savedSessions[sessionKey()];
    started = false;
    paused = false;
    restoreLevel();
    autoStartEnabled = false;
    manualPause = true;
  },
  onClose() {
    editorOpen = false;
    if (editorSelection) {
      mode = editorSelection.mode;
      levelIndex = editorSelection.index;
      $('level').value = String(levelIndex);
      applyLevel();
      restoreLevel();
    }
    autoStartEnabled = false;
    manualPause = true;
    syncStatus('编辑器已关闭 · 请完成校准后开始游玩');
  },
});
const editButton = document.createElement('button');
editButton.id = 'openEditor';
editButton.type = 'button';
editButton.textContent =
  typeof indexedDB === 'undefined' ? '编辑本关谱面' : '正在恢复本地音乐…';
editButton.disabled = typeof indexedDB !== 'undefined';
document.querySelector('aside').append(editButton);
editButton.onclick = () => {
  if (!audioUrl || chartUnavailable()) {
    syncStatus('请先载入可用音乐');
    return;
  }
  saveCurrentLevel();
  musicPlayer.pause();
  editorOpen = true;
  autoStartEnabled = false;
  manualPause = true;
  editor.open();
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden && (guiding() || (started && paused))) {
    resetCalibration();
    warmFrame(false);
  }
  if (
    document.hidden &&
    started &&
    (!paused || launching)
  )
    pauseGame('页面进入后台 · 已暂停，请重新校准后继续', { manual: true });
});

if (typeof indexedDB !== 'undefined')
  listLocalMusic()
    .then((records) => {
      for (const record of records) {
        if (specialRevisions.has(record.slot)) continue;
        if (
          record.slot.startsWith('custom:') &&
          !importedSpecial.has('custom:0') &&
          LEVELS.custom.length === 1 &&
          LEVELS.custom[0]?.[0] === '自定义音乐'
        ) {
          delete LEVELS.custom[0];
        }
        const { blob, ...meta } = record;
        importedSpecial.set(record.slot, {
          ...meta,
          url: URL.createObjectURL(blob),
        });
        if (/^custom:\d+$/.test(record.slot)) {
          const index = Number(record.slot.split(':')[1]);
          customTrack.url = importedSpecial.get(record.slot).url;
          customTrack.name = record.name;
          if (
            Number.isFinite(record.tempo) &&
            record.tempo >= 50 &&
            record.tempo <= 150
          )
            customTrack.tempo = record.tempo;
          LEVELS.custom[index] = [
            record.name,
            record.tempo || 82,
            '跟随你导入的音乐，左右交替踏步',
          ];
          PATTERNS.custom[index] = PATTERNS.custom[0];
        }
      }
      document.dispatchEvent(new Event('rhythm-library-ready'));
      if (!started && !editorOpen) {
        if (mode === 'custom') {
          const selected = levelIndex;
          populateLevels();
          levelIndex = selected;
          $('level').value = selected;
        }
        applyLevel();
        restoreLevel();
        autoStartEnabled = false;
      }
    })
    .catch((error) => syncStatus('本地音乐恢复失败：' + error.message))
    .finally(() => {
      editButton.disabled = false;
      editButton.textContent = '编辑本关谱面';
    });

const feedback = document.createElement('div');
feedback.id = 'scoreFeedback';
feedback.setAttribute('role', 'status');
feedback.setAttribute('aria-live', 'polite');
feedback.textContent = '跟随节奏 · 命中后在此显示反馈';
document.querySelector('.stage').append(feedback);
const soundControls = document.createElement('div');
soundControls.className = 'feedback-controls';
soundControls.innerHTML = /* HTML */ `
  <label>
    <input id="effectMuted" type="checkbox" />
    静音交互与得分音效
  </label>
  <label>
    交互与得分音量
    <input id="effectVolume" type="range" min="0" max="100" value="60" />
  </label>
  <label>
    背景音乐音量
    <input id="musicVolume" type="range" min="0" max="100" value="80" />
  </label>
  <label>
    <input id="reduceFeedback" type="checkbox" />
    减少动态反馈
  </label>
`;
document.querySelector('aside').append(soundControls);
musicPlayer.volume = 0.8;
$('effectMuted').onchange = (e) => {
  effectMuted = e.target.checked;
  if (effectMuted) clearHitSounds();
};
$('effectVolume').oninput = (e) => {
  effectVolume = Number(e.target.value) / 100;
  if (effectVolume === 0) clearHitSounds();
};
$('musicVolume').oninput = (e) => {
  musicBaseVolume = Number(e.target.value) / 100;
  musicPlayer.volume = musicBaseVolume;
};
$('reduceFeedback').onchange = (e) =>
  document.body.classList.toggle('reduce-feedback', e.target.checked);

document.addEventListener('rhythm-flow-navigate', (event = {}) => {
  if (document.body.dataset.helpOpen) return;
  flowConfirmed = false;
  if (started) saveCurrentLevel();
  musicPlayer.pause();
  clearHitSounds();
  const readyForStep = event.detail === 'setup' && !isHandMode();
  manualPause = !readyForStep;
  autoStartEnabled = readyForStep;
  resetCalibration();
  setCameraMinimized(false);
});
document.addEventListener('rhythm-setup-enter', () => {
  flowConfirmed = false;
  const manual = isHandMode() || suppressSetupAutoStart;
  manualPause = manual;
  autoStartEnabled = !manual;
  suppressSetupAutoStart = false;
  resetCalibration();
});

document.addEventListener('rhythm-hand-status', ({ detail }) => {
  if (guiding() && isHandMode()) syncStatus(detail);
});

function scoreHandFrame(hands, at) {
  const detector = mode === 'handmove' ? moveInput : danceInput;
  specialPose = detector.pose(hands);
  specialPose.sampledAt = at;
  const holds = chart instanceof HandChartJudge && chart.holds.length;
  const time = inputTime(at);
  if (holds && !launching) resolveSpecial(time, specialPose);
  const actions = detector === danceInput
    ? danceInput.onBeat(hands, specialPose, chart, time, at)
    : moveInput.update(hands, at);
  for (const action of actions) {
    if (holds && chart.claimed.has(action.hand)) continue;
    input(action.side, action.at, action);
  }
}

document.addEventListener('rhythm-hands', (event) => {
  if (!isHandMode()) return;
  const { hands: rawHands, at } = event.detail;
  pauseIfTrackingLost(at);
  const hands = {};
  for (const side of ['left', 'right']) {
    const points = rawHands?.[side];
    if (
      points?.length === 21 &&
      points.every(
        (p) =>
          Number.isFinite(p.x) &&
          Number.isFinite(p.y) &&
          p.x > 0.02 &&
          p.x < 0.98 &&
          p.y > 0.02 &&
          p.y < 0.98,
      )
    )
      hands[side] = points;
  }
  if (!hands.left || !hands.right) {
    const missing = hands.left ? '右手' : hands.right ? '左手' : '双手';
    warmFrame(false, [], '请让' + missing + '的手指和手腕完整入镜');
    handStableSince = null;
    calibrationReady = false;
    if (started && !paused) scoreHandFrame(hands, at);
    else danceInput.reset();
    moveInput.reset();
    if (canAutoResume())
      syncStatus('已暂停，请让' + missing + '完整入镜，稳定 3 秒后自动继续');
    return;
  }
  if (at - lastValidPoseAt > 500) {
    moveInput.reset();
    handStableSince = null;
    calibrationReady = false;
    // A visible hand keeps its own frame clock during single-hand loss.
    if (!started || paused) danceInput.reset();
  }
  lastValidPoseAt = at;
  if (!started || paused) {
    handStableSince ??= at;
    if (document.hidden || launching) {
      handStableSince = null;
      calibrationReady = false;
      return;
    }
    const remaining = Math.ceil((TRACKING_MS - at + handStableSince) / 1000);
    calibrationReady = remaining <= 0;
    if (guiding()) {
      const detector = mode === 'handmove' ? moveInput : danceInput;
      warmFrame(
        calibrationReady,
        calibrationReady ? detector.update(hands, at) : [],
        '已识别双手，稳定保持 ' + Math.max(0, remaining) + ' 秒',
        true,
      );
      return;
    }
    if (canAutoResume()) {
      if (calibrationReady) {
        flowConfirmed = true;
        enterPlay();
      } else syncStatus('双手已入镜 · 稳定 ' + remaining + ' 秒后自动继续');
    } else if (!started) {
      syncStatus(
        calibrationReady
          ? '双手取景稳定 · 握拳确认'
          : '双手完整入镜，稳定识别3秒',
      );
      if (calibrationReady && flowConfirmed && autoStartEnabled) start();
    }
    return;
  }
  scoreHandFrame(hands, at);
});

document.addEventListener('rhythm-hand-confirm', () => {
  if (
    isHandMode() &&
    !editorOpen &&
    document.body.dataset.v2Stage === 'select'
  ) {
    $('start').click();
    return;
  }
  if (
    !isHandMode() ||
    editorOpen ||
    (document.body.dataset.v2Stage &&
      (document.body.dataset.v2Stage !== 'play' ||
        document.body.dataset.helpOpen))
  )
    return;
  const screen = document.body.dataset.flowScreen;
  if (
    screen !== 'setup' &&
    !(
      screen === 'play' &&
      started &&
      paused &&
      !launching
    )
  )
    return;
  flowConfirmed = true;
  autoStartEnabled = true;
  manualPause = false;
  if (started && paused) {
    if (calibrationReady) enterPlay();
    else syncStatus('握拳已确认 · 请保持双手完整入镜，完成3秒校准后继续');
  } else start();
});

$('customLongNotes').onchange = async (event) => {
  if (mode !== 'custom' || !specialTrack()?.url) return;
  if (editorOpen || savedEditorChart()) {
    syncStatus(
      '当前有编辑中的或已保存的手动谱面，不自动覆盖；长条选项将用于下次导入音乐',
    );
    return;
  }
  const key = sessionKey(),
    track = specialTrack(),
    control = event.target;
  control.disabled = true;
  try {
    const response = await fetch(track.url);
    if (!response.ok) throw Error('无法读取本地音乐');
    const blob = await response.blob();
    if (sessionKey() !== key) return;
    await importSpecialMusic(
      new File([blob], track.name || 'local-audio', { type: blob.type }),
      {
        holdOption: control.checked,
        inputOption: track.inputMode || 'step',
      },
    );
  } catch (error) {
    syncStatus('重新分析失败：' + error.message);
  } finally {
    control.disabled = false;
  }
};

$('customInputMode').onchange = async () => {
  if (mode !== 'custom') return;
  if (editorOpen) {
    $('customInputMode').value = specialTrack()?.inputMode || 'step';
    syncStatus('请先关闭谱面编辑器再切换玩法');
    return;
  }
  const chosen = $('customInputMode').value === 'hand' ? 'hand' : 'step',
    key = sessionKey(),
    track = specialTrack();
  saveCurrentLevel();
  flowConfirmed = false;
  resetCalibration();
  autoStartEnabled = chosen === 'step';
  manualPause = chosen === 'hand';
  if (track) track.inputMode = chosen;
  delete savedSessions[key];
  started = false;
  paused = false;
  applyLevel();
  restoreLevel();
  autoStartEnabled = chosen === 'step';
  manualPause = chosen === 'hand';
  syncStatus(readinessMessage());
  if (cameraStream) {
    if (isHandMode()) cancelAnimationFrame(poseAnimation);
    else void loadPose();
  }
  if (track) {
    try {
      const stored = (await listLocalMusic()).find(
        (record) => record.slot === key,
      );
      if (stored) await saveLocalMusic({ ...stored, inputMode: chosen });
    } catch (error) {
      syncStatus('当前玩法已切换，但本地保存失败：' + error.message);
    }
  }
};

const deleteCustomButton = document.createElement('button');
deleteCustomButton.type = 'button';
deleteCustomButton.textContent = '删除本关';
deleteCustomButton.hidden = mode !== 'custom';
document.querySelector('aside').append(deleteCustomButton);
function syncDeleteCustomButton() {
  deleteCustomButton.hidden = mode !== 'custom';
  deleteCustomButton.disabled =
    editorOpen ||
    !specialTrack() ||
    specialImportsPending.has(sessionKey());
}
new MutationObserver(syncDeleteCustomButton).observe(document.body, {
  attributes: true,
  attributeFilter: ['data-active-mode'],
});
$('level').addEventListener('change', syncDeleteCustomButton);
async function compactCustomLevels(deletedIndex, records) {
  const remain = [];
  LEVELS.custom.forEach((row, old) => {
    if (old === deletedIndex || !row) return;
    if (!importedSpecial.has('custom:' + old) && row[0] === '自定义音乐')
      return;
    remain.push({
      old,
      row,
      pattern: PATTERNS.custom[old] || PATTERNS.custom[0],
    });
  });
  const oldToNew = new Map(remain.map((item, index) => [item.old, index]));
  LEVELS.custom.length = 0;
  PATTERNS.custom.length = 0;
  remain.forEach((item, index) => {
    LEVELS.custom[index] = item.row;
    PATTERNS.custom[index] = item.pattern;
  });
  if (!remain.length) {
    LEVELS.custom[0] = ['自定义音乐', 82, '导入音乐创建关卡'];
    PATTERNS.custom[0] = PATTERNS.daily[0];
  }
  for (const [key, value] of [...importedSpecial])
    if (/^custom:\d+$/.test(key)) {
      importedSpecial.delete(key);
      const next = oldToNew.get(Number(key.slice(7)));
      if (next !== undefined) importedSpecial.set('custom:' + next, value);
    }
  const finalSlots = new Set(oldToNew.values());
  for (const [old, next] of oldToNew) {
    const record = records.find(
      (record) => record.slot === 'custom:' + old,
    );
    if (record) await saveLocalMusic({ ...record, slot: 'custom:' + next });
  }
  for (const record of records) {
    const old = Number(record.slot.slice(7));
    if (!finalSlots.has(old)) await deleteLocalMusic(record.slot);
  }
  const histories = new Map();
  for (const item of remain) {
    const raw = localStorage.getItem('rhythm-history:custom:' + item.old);
    if (raw !== null) histories.set(item.old, raw);
  }
  for (const key of Object.keys(localStorage))
    if (key.startsWith('rhythm-history:custom:'))
      localStorage.removeItem(key);
  for (const [old, raw] of histories)
    localStorage.setItem('rhythm-history:custom:' + oldToNew.get(old), raw);
  tempoPrefs.reorderCustom(oldToNew);
  const sessions = {};
  for (const [key, value] of Object.entries(savedSessions))
    if (/^custom:\d+$/.test(key)) {
      const next = oldToNew.get(Number(key.slice(7)));
      if (next !== undefined) sessions['custom:' + next] = value;
    }
  for (const key of Object.keys(savedSessions))
    if (key.startsWith('custom:')) delete savedSessions[key];
  Object.assign(savedSessions, sessions);
  for (const key of [...specialRevisions.keys()])
    if (key.startsWith('custom:')) specialRevisions.delete(key);
  for (const key of [...specialImportsPending])
    if (key.startsWith('custom:')) specialImportsPending.delete(key);
  return Math.min(deletedIndex, Math.max(0, LEVELS.custom.length - 1));
}
deleteCustomButton.onclick = async () => {
  if (
    mode !== 'custom' ||
    editorOpen ||
    !specialTrack() ||
    specialImportsPending.has(sessionKey())
  )
    return;
  const index = levelIndex,
    key = sessionKey(),
    track = specialTrack();
  if (
    !confirm(
      '删除“' +
        LEVELS.custom[index][0] +
        '”？此操作将删除本机音乐、编辑谱面和本关记录，无法撤销。',
    )
  )
    return;
  deleteCustomButton.disabled = true;
  try {
    const records = (await listLocalMusic()).filter((record) =>
      /^custom:\d+$/.test(record.slot),
    );
    await deleteLocalMusic(key);
    if (mode !== 'custom' || levelIndex !== index) return;
    localStorage.removeItem('rhythm-chart:v1:custom:' + track.musicId);
    localStorage.removeItem('rhythm-chart:v1:' + track.musicId);
    musicPlayer.pause();
    specialRevisions.set(key, (specialRevisions.get(key) || 0) + 1);
    const wanted = await compactCustomLevels(index, records);
    if (track.url?.startsWith('blob:')) URL.revokeObjectURL(track.url);
    started = false;
    paused = false;
    populateLevels();
    levelIndex = Math.min(wanted, LEVELS.custom.length - 1);
    $('level').value = String(levelIndex);
    applyLevel();
    restoreLevel();
    autoStartEnabled = false;
    syncStatus('关卡已删除');
  } catch (error) {
    syncStatus('删除失败：' + error.message);
  } finally {
    syncDeleteCustomButton();
  }
};
syncDeleteCustomButton();
// Deployment marker: only reaches here when all top-level game handlers were attached.
document.body.dataset.gameReady = '1';

// Guided entry owns launch and resume. Never derive readiness from displayed text.
document.addEventListener('rhythm-guide-reset', () => {
  if (!guiding()) return;
  manualPause = true;
  flowConfirmed = false;
  autoStartEnabled = false;
  setCameraMinimized(false);
  playerTracker.reset();
  poseTarget = null;
  resetCalibration();
  syncStatus(
    isHandMode()
      ? '请保持双手完整入镜 3 秒'
      : '请保持双髋、双踝和双脚完整入镜 3 秒',
  );
  if (cameraStream && !isHandMode() && !poseLandmarker) void loadPose(true);
});
document.addEventListener('rhythm-guide-confirm', (event) => {
  if (
    !guiding() ||
    !calibrationReady ||
    document.hidden ||
    !cameraStream ||
    performance.now() - lastValidPoseAt > 500 ||
    launching ||
    chartUnavailable() ||
    editorOpen
  )
    return;
  if (event.detail.resume && (!started || !paused)) return;
  if (mode === 'custom' && (!customTrack.url || customTrack.analyzing))
    return;
  document.body.dataset.v2Stage = 'play';
  flowConfirmed = true;
  manualPause = false;
  danceInput.reset();
  moveInput.reset();
  if (event.detail.resume) enterPlay();
  else start();
});
document.addEventListener('rhythm-help-open', () => {
  if (!started) return;
  if (!paused || launching)
    pauseGame(undefined, { manual: true });
  manualPause = true;
});
