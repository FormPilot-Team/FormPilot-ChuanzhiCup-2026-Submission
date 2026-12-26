// V2 guided entry: brand landing -> selection -> full-screen
// calibration + 3-beat warm-up -> play.
// Existing scoring, camera and editor modules remain the single source of truth.
import { mountLanternWalk } from './lantern-walk.js';
import { Warmup } from './warmup.js';
const body = document.body;
const main = document.querySelector('main');
const stage = document.querySelector('.stage');
const cameraCard = document.querySelector('.camera-card');
const layout = document.querySelector('.layout');

const landing = document.createElement('section');
landing.id = 'v2Landing';
landing.innerHTML = /* HTML */ `
  <div class="v2-landing-art" aria-hidden="true">
    <i class="sea-petal" style="left:6%;animation-delay:-3s"></i>
    <i class="sea-petal" style="left:17%;animation-delay:-7s"></i>
    <i class="sea-petal" style="left:73%;animation-delay:-5s"></i>
    <i class="sea-petal" style="left:84%;animation-delay:-1s"></i>
  </div>
  <div class="v2-landing-content">
    <p class="v2-kicker">跟随音乐 · 轻松动起来</p>
    <h1 class="v2-brand-title">节奏同行</h1>
    <p class="v2-brand-sub">
      用踏步或手势接住节拍。先选一种玩法，再选一首喜欢的音乐。
    </p>
    <div class="v2-entries" role="group" aria-label="选择玩法">
      <button class="v2-entry step" data-v2-group="step">
        <span class="v2-icon" aria-hidden="true"></span>
        <b>踏步模式</b>
        <small>日常、闽筝、平衡与弹跳。抬起左脚或右脚接住音块。</small>
      </button>
      <button class="v2-entry hand" data-v2-group="hand">
        <span class="v2-icon" aria-hidden="true"></span>
        <b>手势模式</b>
        <small>双手面向镜头。握拳准备，张掌或挥动完成动作。</small>
      </button>
      <button class="v2-entry workshop" data-v2-group="workshop">
        <span class="v2-icon" aria-hidden="true"></span>
        <b>音乐工坊</b>
        <small>导入自己的音乐，编辑并保存节奏谱面，再回来游玩。</small>
      </button>
    </div>
    <span class="v2-landing-note">
      需要摄像头；首次加载识别模型时请保持联网
    </span>
    <div class="v2-secondary">
      <button type="button" data-v2-secondary="settings">设置</button>
      <button type="button" data-v2-secondary="records">本机最高分</button>
    </div>
  </div>
`;
main.append(landing);
mountLanternWalk();

const calibration = document.createElement('section');
calibration.id = 'v2Stage';
calibration.hidden = true;
calibration.innerHTML = /* HTML */ `
  <div class="v2-stage-head">
    <div>
      <h2>取景与热身</h2>
      <small id="v2CalibrationHint">请让双脚或双手完整入镜</small>
    </div>
    <button type="button" id="v2CalibrationBack">返回选择</button>
  </div>
  <div id="v2CalibrationBody">
    <div class="v2-pose-guide" id="v2PoseGuide"></div>
    <div class="v2-camera-slot" id="v2CameraSlot"></div>
    <div class="v2-guide-copy">
      <h3>站稳，准备开始</h3>
      <p id="v2GuideText">
        请站在画面内，保持髋部、双踝与双脚（或双手）完整入镜，让系统稳定识别。
      </p>
      <div class="v2-warmup">
        <p class="v2-warmup-progress" id="v2WarmProgress">请完成三拍热身</p>
        <div class="v2-warmup-discs" aria-label="三拍示范">
          <i>1</i>
          <i>2</i>
          <i>3</i>
        </div>
      </div>
    </div>
  </div>
  <div class="v2-stage-actions">
    <button type="button" id="v2CalibrationRetry">重新取景</button>
    <span id="v2AutoStart">热身后稳定入镜 3 秒自动开始</span>
  </div>
`;
body.append(calibration);

const back = document.createElement('button');
back.id = 'v2Back';
back.type = 'button';
back.textContent = '返回主入口';
back.hidden = true;
body.append(back);

const helpOpen = document.createElement('button');
helpOpen.id = 'v2HelpOpen';
helpOpen.type = 'button';
helpOpen.textContent = '帮助与暂停';
stage.querySelector('.stage-top').append(helpOpen);
const helpModal = document.createElement('div');
helpModal.id = 'v2HelpModal';
helpModal.innerHTML = /* HTML */ `
  <div
    class="v2-help-card"
    role="dialog"
    aria-modal="true"
    aria-labelledby="v2HelpTitle"
  >
    <h3 id="v2HelpTitle">需要帮助吗？</h3>
    <p>
      跟随轨道提示完成动作。长条需要保持到尾部达线。
    </p>
    <div class="v2-help-actions">
      <button type="button" id="v2HelpPause" class="primary">
        继续游戏
      </button>
      <button type="button" id="v2HelpRecalibrate">重新校准</button>
      <button data-secondary="settings">全局设置</button>
      <button data-secondary="records">本机最高分</button>
      <button data-secondary="history" class="wide">本关历史</button>
      <button type="button" id="v2HelpHome" class="wide">返回主入口</button>
      <button type="button" id="v2HelpClose" class="wide">关闭</button>
    </div>
  </div>
`;
body.append(helpModal);

let group = 'step',
  selectedMode = 'daily';
const isHand = () =>
  ['handdance', 'handmove'].includes(selectedMode) ||
  (selectedMode === 'custom' &&
    document.getElementById('customInputMode')?.value === 'hand');
const groupModes = {
  step: ['daily', 'minzheng', 'balance', 'jump'],
  hand: ['handdance', 'handmove'],
  workshop: ['custom'],
};

function setStage(name) {
  if (name === 'select') back.textContent = '返回主入口';
  body.dataset.v2Stage = name;
  landing.hidden = name !== 'landing';
  back.hidden = name !== 'select';
  calibration.hidden = name !== 'calibration';
}
function showLanding() {
  setStage('landing');
  restoreCamera();
}
function selectGroup(next) {
  group = next;
  const target = groupModes[group][0];
  const button = document.querySelector('nav [data-mode="' + target + '"]');
  if (!button) return;
  button.click();
  selectedMode = target;
  for (const b of document.querySelectorAll('nav [data-mode]'))
    b.classList.toggle(
      'v2-hidden',
      !groupModes[group].includes(b.dataset.mode),
    );
  document.getElementById('v2Back').hidden = false;
  setStage('select');
}
function restoreCamera() {
  if (cameraCard && layout && cameraCard.parentElement !== layout) {
    layout.insertBefore(cameraCard, stage || null);
  }
  cameraCard?.classList.remove('v2-camera-moved');
}
function moveCamera() {
  const slot = document.getElementById('v2CameraSlot');
  if (cameraCard && slot && cameraCard.parentElement !== slot) {
    slot.append(cameraCard);
    cameraCard.classList.add('v2-camera-moved');
  }
}
function setCalibrationText(text) {
  if (resume && /热身|三拍/.test(text)) text = '请保持完整入镜';
  const el = document.getElementById('v2CalibrationHint');
  if (el && el.textContent !== text) el.textContent = text;
  if (inGuide() && isHand() && !warmup.ready && !warmup.complete) {
    const prompt = byId('v2WarmProgress');
    if (text && prompt.textContent !== text) prompt.textContent = text;
  }
}
function openCameraIfNeeded() {
  const cameraButton = document.getElementById('camera');
  if (cameraButton && /开启/.test(cameraButton.textContent || ''))
    cameraButton.click();
}
const byId = (id) => document.getElementById(id);
const emit = (type, detail) =>
  document.dispatchEvent(new CustomEvent(type, { detail }));
const warmup = new Warmup();
let resume = false;
const autoStart = byId('v2AutoStart');
const discs = [...calibration.querySelectorAll('.v2-warmup-discs i')];
const inGuide = () => body.dataset.v2Stage === 'calibration';
const moving = () => body.dataset.activeMode === 'handmove';
function drawGuide() {
  const hand = isHand();
  byId('v2PoseGuide').classList.toggle('ready', warmup.ready);
  if (resume) {
    const tracking = warmup.stableSince !== null;
    calibration.querySelector('h3').textContent = tracking
      ? '正在确认识别状态' : hand ? '请将双手放入画面' : '请站在画面内';
    byId('v2GuideText').textContent = hand
      ? '请让双手的手掌、手指和手腕完整入镜。'
      : '请让双髋、双踝和双脚完整入镜，保持站稳。';
    autoStart.textContent = tracking && warmup.remaining
      ? warmup.remaining + ' 秒后继续'
      : '稳定识别 3 秒后自动继续';
    setCalibrationText(tracking ? '已检测到动作，请保持稳定' : '等待识别');
    return;
  }
  const side = warmup.next === 'right' ? '右' : '左';
  const action = moving()
    ? side + '手向' + side + '挥动'
    : hand
      ? '握拳后张开' + side + '掌'
      : '抬起' + side + '脚';
  discs.forEach((disc, index) => {
    disc.textContent =
      (index === 1 ? '右' : '左') + (moving() ? '手' : hand ? '掌' : '脚');
    disc.classList.toggle('pulse', index < warmup.count);
    disc.classList.toggle(
      'current',
      warmup.ready && index === warmup.count,
    );
  });
  const verb = resume ? '继续' : '开始';
  autoStart.textContent = '热身后稳定入镜 3 秒自动' + verb;
  if (warmup.complete) {
    calibration.querySelector('h3').textContent = '热身完成';
    byId('v2GuideText').textContent = hand
      ? '请保持双手完整入镜，无需点击'
      : '双脚落地站稳，保持完整入镜';
    const waiting = warmup.stableSince === null;
    const message = waiting
      ? '等待恢复取景'
      : warmup.remaining
        ? warmup.remaining + ' 秒后自动' + verb
        : warmup.ready ? '正在' + verb : '请保持稳定';
    byId('v2WarmProgress').textContent = '3 / 3 拍 · ' + message;
    autoStart.textContent = '保持入镜，自动' + verb;
    setCalibrationText(warmup.ready ? '取景稳定 · 热身完成' : '请保持完整入镜');
    return;
  }
  byId('v2GuideText').textContent = hand
    ? '双手保持入镜，按顺序完成三个动作'
    : '双髋、双踝和双脚完整入镜，抬脚后放回地面';
  calibration.querySelector('h3').textContent = warmup.ready
    ? action
    : hand
      ? '双手入镜，准备开始'
      : '站稳，准备开始';
  byId('v2WarmProgress').textContent = warmup.ready
    ? '已完成 ' + warmup.count + ' / 3 拍'
    : '稳定识别 3 秒后，跟着提示热身';
  setCalibrationText(
    warmup.ready
      ? '取景稳定 · 校准完成'
      : byId('status').textContent || '请调整站位',
  );
}
let expiry;
function beginCalibration(continuing = false) {
  calibration.scrollTop = 0;
  clearTimeout(expiry);
  resume = continuing;
  byId('v2CalibrationBack').textContent = resume ? '返回暂停' : '返回选择';
  warmup.reset();
  if (resume) warmup.count = 3;
  calibration.classList.toggle('resume-only', resume);
  calibration.querySelector('h2').textContent = resume ? '恢复识别' : '取景与热身';
  calibration.querySelector('.v2-warmup').hidden = resume;
  setStage('calibration');
  moveCamera();
  byId('v2PoseGuide').classList.toggle('hands', isHand());
  emit('rhythm-guide-reset');
  openCameraIfNeeded();
  drawGuide();
}
new MutationObserver(() => {
  if (inGuide() && !warmup.ready)
    setCalibrationText(byId('status').textContent);
}).observe(byId('status'), {
  childList: true,
  subtree: true,
  characterData: true,
});
document.addEventListener('rhythm-warmup-frame', ({ detail }) => {
  if (!inGuide()) return;
  clearTimeout(expiry);
  const oldCount = warmup.count,
    wasReady = warmup.ready,
    remaining = warmup.remaining,
    waiting = warmup.stableSince === null;
  const tracked = !document.hidden && (detail.tracked ?? detail.ready);
  const launch = warmup.sample(
    !document.hidden && detail.ready,
    detail.actions,
    moving(),
    performance.now(),
    tracked,
  );
  if (
    oldCount !== warmup.count ||
    wasReady !== warmup.ready ||
    remaining !== warmup.remaining ||
    waiting !== (warmup.stableSince === null)
  )
    drawGuide();
  if (!detail.ready && detail.hint && isHand())
    setCalibrationText(detail.hint);
  if (launch) {
    emit('rhythm-guide-confirm', { resume });
    if (!inGuide()) return;
    setCalibrationText('正在等待取景与音乐就绪');
  }
  if (tracked)
    expiry = setTimeout(() => {
      if (!inGuide()) return;
      warmup.sample(false, []);
      emit('rhythm-guide-reset');
      drawGuide();
      setCalibrationText('画面中断，请重新取景');
    }, 650);
});
byId('v2CalibrationRetry').onclick = () => beginCalibration(resume);
byId('v2CalibrationBack').onclick = () => {
  restoreCamera();
  if (resume) {
    setStage('play');
    body.dataset.cameraMinimized = '1';
    showHelp();
  } else setStage('select');
};
byId('start').addEventListener(
  'click',
  (event) => {
    if (body.dataset.v2Stage !== 'select') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const editor = document.querySelector('.chart-editor:not([hidden])');
    if (editor) {
      editor.scrollIntoView({ block: 'start' });
      return;
    }
    if (
      selectedMode === 'custom' &&
      !byId('musicPlayer').getAttribute('src')
    ) {
      byId('status').textContent = '请先导入本地音乐';
      return;
    }
    beginCalibration();
  },
  true,
);
function navigate(view) {
  emit('rhythm-flow-navigate', view);
}
landing.addEventListener('click', (event) => {
  const entry = event.target.closest('[data-v2-group]');
  if (entry) selectGroup(entry.dataset.v2Group);
  const secondary = event.target.closest('[data-v2-secondary]');
  if (secondary) navigate(secondary.dataset.v2Secondary);
});
const historyButton = document.createElement('button');
historyButton.id = 'levelHistory';
historyButton.type = 'button';
historyButton.textContent = '本关历史';
historyButton.onclick = () => navigate('history');
layout.append(historyButton);
back.onclick = () => {
  if (body.dataset.helpOpen) {
    emit('rhythm-flow-play');
    showHelp();
  } else if (body.dataset.flowScreen === 'history') {
    navigate('setup');
    historyButton.focus({ preventScroll: true });
  } else navigate('home');
};
document.addEventListener('rhythm-recovery', () => {
  closeHelp();
  beginCalibration(true);
});
document.addEventListener('rhythm-flow-play', () => {
  setStage('play');
  restoreCamera();
});
document.addEventListener('rhythm-flow-navigate', (event) => {
  if (event.detail === 'home') showLanding();
  else if (['settings', 'records', 'history'].includes(event.detail)) {
    setStage('secondary');
    back.hidden = false;
    back.textContent = body.dataset.helpOpen
      ? '返回暂停'
      : event.detail === 'history' ? '返回关卡' : '返回主入口';
  } else if (event.detail === 'setup') setStage('select');
});
document.addEventListener('rhythm-result', () => {
  setStage('result');
  restoreCamera();
});
document.addEventListener('rhythm-result-replay', () => beginCalibration());
document.addEventListener('rhythm-result-closed', () => {
  if (body.dataset.v2Stage === 'result') setStage('select');
});
function showHelp() {
  helpModal.querySelector('p').textContent = moving()
    ? '普通块移动触碰。长条头部达线时用对应手划动，停住直到尾部达线，再用同一只手划动一次，方向不限。'
    : isHand()
      ? '普通块握拳后张掌。长条头部达线时张开对应手掌，保持到尾部达线后再收掌握拳。'
      : '音块达线时抬起对应脚，长条保持至结束，双侧连接块轻跳一次。';
  body.dataset.helpOpen = '1';
  emit('rhythm-help-open');
  helpModal.classList.add('open');
  byId('v2HelpPause').focus();
}
function closeHelp() {
  delete body.dataset.helpOpen;
  helpModal.classList.remove('open');
}
helpOpen.onclick = showHelp;
byId('v2HelpClose').onclick = closeHelp;
byId('v2HelpPause').onclick = () => {
  closeHelp();
  byId('pause').click();
};
byId('v2HelpRecalibrate').onclick = () => {
  closeHelp();
  beginCalibration(true);
};
byId('v2HelpHome').onclick = () => {
  closeHelp();
  navigate('home');
};
helpModal.addEventListener('click', (event) => {
  const view = event.target.dataset.secondary;
  if (!view) return;
  helpModal.classList.remove('open');
  navigate(view);
});

function syncSkin() {
  selectedMode = body.dataset.activeMode || selectedMode;
  body.dataset.v2Skin = ['daily', 'minzheng', 'balance', 'jump'].includes(
    body.dataset.activeMode,
  )
    ? 'coast'
    : ['handdance', 'handmove'].includes(body.dataset.activeMode)
      ? 'gesture'
      : 'dynamic';
}
new MutationObserver(syncSkin).observe(body, {
  attributes: true,
  attributeFilter: ['data-active-mode'],
});
syncSkin();

showLanding();
body.dataset.v2Ready = '1';
document.getElementById('startupStatus')?.remove();
document.getElementById('startupGate')?.remove();
