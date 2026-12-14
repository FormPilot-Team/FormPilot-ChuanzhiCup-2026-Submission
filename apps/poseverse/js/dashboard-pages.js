import {
  DEFAULT_COMMERCE_STATE,
  DEFAULT_WARDROBE_STATE,
  OUTFIT_ITEMS,
  STORE_ITEMS,
  equipOutfit,
  findOutfit,
  findStoreItem,
  normalizeCommerceState,
  normalizeWardrobeState,
  purchaseStoreItem,
} from './wardrobe-store.js?v=20260812-models';
import { applyDisplayModePreferences } from './display-mode-runtime.js?v=20260813-true-fullscreen-1';

const STORAGE_KEYS = Object.freeze({
  commerce: 'poseverse.dashboard-commerce.v1',
  wardrobe: 'poseverse.dashboard-wardrobe.v1',
  settings: 'poseverse.dashboard-settings.v1',
});

export const DEFAULT_DASHBOARD_SETTINGS = Object.freeze({
  quality: '高',
  fps: '120',
  theme: 'deep',
  windowMode: 'windowed',
  aspectRatio: '16:10',
  uiScale: '100%',
  sensitivity: '标准',
  reminderTime: '20:00',
  contrast: false,
  sound: true,
  mirror: true,
  skeleton: true,
  autoCalibration: true,
  safetyStop: true,
  trainingReminder: true,
  weeklyReport: true,
  achievementNotice: true,
  localHistory: true,
  personalization: true,
  diagnostics: false,
});

export const DASHBOARD_THEMES = Object.freeze({
  deep: Object.freeze({ label: '深空紫' }),
  star: Object.freeze({ label: '星河蓝' }),
  aurora: Object.freeze({ label: '极光青' }),
  arena: Object.freeze({ label: '活力橙' }),
});

const DASHBOARD_THEME_ALIASES = Object.freeze(Object.fromEntries(
  Object.entries(DASHBOARD_THEMES).flatMap(([key, theme]) => [[key, key], [theme.label, key]]),
));

export function normalizeDashboardTheme(value) {
  return DASHBOARD_THEME_ALIASES[String(value || '').trim()] || DEFAULT_DASHBOARD_SETTINGS.theme;
}

export function applyDashboardTheme(root, value) {
  const theme = normalizeDashboardTheme(value);
  if (root?.dataset) root.dataset.uiTheme = theme;
  return theme;
}

export const PAGE_DEFINITIONS = Object.freeze([
  { id: 'login', label: '登录页' },
  { id: 'overview', label: '首页 / 概览' },
  { id: 'training', label: '训练中心' },
  { id: 'body', label: '身体图谱' },
  { id: 'games', label: '游戏中心' },
  { id: 'game-detail', label: '游戏详情' },
  { id: 'boxing', label: '拳击对战' },
  { id: 'live', label: '训练中界面' },
  { id: 'completion', label: '训练完成反馈' },
  { id: 'reports', label: '训练报告' },
  { id: 'devices', label: '设备管理' },
  { id: 'store', label: '元境商城' },
  { id: 'wardrobe', label: '角色装扮' },
  { id: 'friends', label: '好友与排行榜' },
  { id: 'achievements', label: '成就系统' },
  { id: 'settings', label: '设置中心' },
  { id: 'profile', label: '个人中心' },
]);

export const NAV_VIEW_MAP = Object.freeze({
  元境首页: 'overview',
  训练中心: 'training',
  游戏: 'games',
  身体图谱: 'body',
  训练报告: 'reports',
  我的设备: 'devices',
  元境商城: 'store',
  设置: 'settings',
  通知: 'profile',
  探索元境: 'overview',
  成长记录: 'achievements',
});

const TAB_VIEW_MAP = Object.freeze({
  概览: 'overview',
  训练计划: 'training',
  身体图谱: 'body',
  竞技模式: 'games',
});

const PAGE_IDS = new Set(PAGE_DEFINITIONS.map((page) => page.id));

export function resolveDashboardView(value, fallback = 'overview') {
  if (PAGE_IDS.has(value) && value !== 'login') return value;
  return NAV_VIEW_MAP[value] || TAB_VIEW_MAP[value] || fallback;
}

function readStorage(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return value && typeof value === 'object' ? { ...fallback, ...value } : { ...fallback };
  } catch (_) {
    return { ...fallback };
  }
}

function writeStorage(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) {}
  return value;
}

const trainingItems = [
  ['肩颈舒展', '肩颈放松', '6 分钟', 'preview'],
  ['唤醒训练', '全身激活', '8 分钟', 'fantasy'],
  ['力量强化', '核心稳定', '10 分钟', 'ninja'],
  ['柔和拉伸', '恢复活动度', '7 分钟', 'stretch'],
  ['平衡训练', '左右协调', '9 分钟', 'balance'],
  ['有氧节拍', '耐力提升', '12 分钟', 'aerobic'],
];

const gameItems = [
  { title: '城市赛车', copy: '转向与下肢活力', art: 'city', chapter: '城市赛车', detail: '用左右侧倾控制赛车转向，在高速赛道中完成下肢节奏和核心稳定挑战。', tags: ['方向控制', '下肢活力', '1 人'] },
  { title: '奇幻闯关', copy: '全身协调与平衡', art: 'fantasy', chapter: '奇幻闯关', detail: '在浮岛世界中跳跃、下蹲和保持平衡，收集能量并修复元境道路。', tags: ['全身协调', '平衡训练', '1 人'] },
  { title: '忍者对决', copy: '反应与肩颈活动', art: 'ninja', chapter: '忍者对决', detail: '跟随攻击提示完成格挡、闪避和定向动作，训练反应速度与肩颈活动度。', tags: ['反应训练', '肩颈活动', '1-2 人'] },
  { title: '竞技足球', copy: '下肢控制与节奏', art: 'arena', chapter: '竞技足球', detail: '通过抬腿、侧移和定点踢击完成射门挑战，建立稳定的下肢控制节奏。', tags: ['下肢控制', '节奏训练', '1-2 人'] },
  { title: '拳击对战', copy: '上肢力量与反应', art: 'boxing', chapter: '拳击对战', detail: '用格挡、闪避和连续出拳完成节奏挑战，系统会根据动作质量自动调节速度。', tags: ['反应训练', '上肢力量', '1 人'] },
  { title: '光弦竞技场', copy: '瞄准与上肢稳定', art: 'holo-archery', chapter: '光弦竞技场', detail: '在高空靶场观察风向，完成瞄准、拉弓与放箭，训练肩臂协调和稳定控制。', tags: ['上肢稳定', '目标瞄准', '1 人'] },
  { title: '星环投掷', copy: '肩部活动与瞄准', art: 'space', chapter: '奇幻闯关', detail: '沿着星轨投出能量环，命中不同距离的目标，提升肩部活动范围与瞄准稳定性。', tags: ['肩部活动', '目标瞄准', '1 人'] },
  { title: '节奏体感', copy: '韵律与耐力', art: 'rhythm', chapter: '城市赛车', detail: '踩准发光节拍并完成连续侧步，在音乐节奏中训练耐力和全身协调。', tags: ['韵律训练', '心肺耐力', '1 人'] },
  { title: '跟练挑战', copy: '动作精度与稳定', art: 'coach', chapter: '奇幻闯关', detail: '同步模仿虚拟教练的伸展与平衡动作，实时比较关节角度和动作完成度。', tags: ['动作精度', '核心稳定', '1 人'] },
];

const friends = [
  ['云端追风者', 'Lv.21', '在线', '12990'],
  ['星月小王子', 'Lv.19', '训练中', '11290'],
  ['PoseMaster', 'Lv.18', '在线', '9850'],
  ['健身小王子', 'Lv.16', '离线', '8750'],
  ['四电光球', 'Lv.15', '休息中', '7420'],
];

const achievements = [
  ['训练新手', '完成首次体感训练', 100, true],
  ['坚持一周', '连续训练 7 天', 200, true],
  ['动作大师', '累计获得 20 次三星', 300, false],
  ['觉醒达人', '解锁 6 个身体能力节点', 500, false],
];

function pageHead(kicker, title, copy, action = '') {
  return `<header class="pv-page-head"><div><span>${kicker}</span><h2>${title}</h2><p>${copy}</p></div>${action}</header>`;
}

function trainingCards() {
  return trainingItems.map(([title, copy, duration, art], index) => `
    <article class="pv-training-card">
      <div class="pv-card-art pv-art-${art}"><span>${duration}</span></div>
      <div><span>计划 ${String(index + 1).padStart(2, '0')}</span><h3>${title}</h3><p>${copy}</p></div>
      <button type="button" data-dashboard-view="live" aria-label="查看${title}">›</button>
    </article>`).join('');
}

function gameCards() {
  return gameItems.map(({ title, copy, art, chapter }, index) => `
    <article class="pv-game-card" data-game-category="${index < 4 ? '推荐' : index < 6 ? '竞技' : '训练'}">
      <div class="pv-card-art pv-art-${art}"><span>${index % 2 ? '4.8' : '4.9'} ★</span></div>
      <div><h3>${title}</h3><p>${copy}</p><small>${index % 3 === 0 ? '1-2 人' : '单人'} · 约 ${6 + index} 分钟</small></div>
      <button type="button" data-dashboard-view="game-detail" data-game-title="${title}" data-game-chapter="${chapter}" data-game-art="${art}">详情</button>
    </article>`).join('');
}

function storeCards() {
  const commerce = normalizeCommerceState(readStorage(STORAGE_KEYS.commerce, DEFAULT_COMMERCE_STATE));
  return STORE_ITEMS.map((item) => {
    const owned = commerce.owned.includes(item.id);
    const ownedAction = item.category === 'outfit'
      ? `<button type="button" data-try-item="${item.id}">立即试穿</button>`
      : '<button type="button" disabled>已拥有</button>';
    return `<article class="pv-store-item ${owned ? 'is-owned' : ''}" data-store-item="${item.id}" data-store-category="${item.category}">
      <div class="pv-store-art"><img src="${item.asset}" alt="${item.name}商品预览" /></div>
      <div class="pv-store-item-copy"><span>${item.category === 'outfit' ? '角色服装' : item.category === 'partner' ? '互动伙伴' : '贴片挂饰'}</span><h3>${item.name}</h3><p>${item.description}</p></div>
      ${owned ? ownedAction : `<button type="button" data-buy-item="${item.id}">${item.currency === 'gems' ? '晶石' : '金币'} ${item.price}</button>`}
    </article>`;
  }).join('');
}

function wardrobeCards() {
  const commerce = normalizeCommerceState(readStorage(STORAGE_KEYS.commerce, DEFAULT_COMMERCE_STATE));
  const state = normalizeWardrobeState(readStorage(STORAGE_KEYS.wardrobe, DEFAULT_WARDROBE_STATE), commerce);
  return OUTFIT_ITEMS.map((item) => {
    const owned = commerce.owned.includes(item.id);
    const previewing = state.preview === item.id;
    const equipped = state.equipped === item.id;
    return `<button class="pv-wardrobe-item ${previewing ? 'active' : ''} ${owned ? '' : 'is-locked'}" type="button" data-preview-outfit="${item.id}" aria-pressed="${previewing}">
      <img src="${item.asset}" alt="${item.name}试穿预览" />
      <span class="pv-wardrobe-item-copy"><b>${item.name}</b><small>${item.tone}</small></span>
      <em>${equipped ? '已装备' : owned ? '已拥有' : `金币 ${item.price}`}</em>
    </button>`;
  }).join('');
}

function friendsRows() {
  return friends.map(([name, level, state, score], index) => `
    <li><span class="pv-avatar pv-avatar-${index + 1}">${name.slice(0, 1)}</span><div><b>${name}</b><small>${level} · ${state}</small></div><strong>${score}</strong><button type="button" data-friend-action="${name}">${state === '在线' ? '邀请' : '查看'}</button></li>`).join('');
}

function achievementRows() {
  return achievements.map(([title, copy, reward, complete], index) => `
    <article class="pv-achievement ${complete ? 'complete' : ''}"><div class="pv-achievement-mark">${index + 1}</div><div><h3>${title}</h3><p>${copy}</p><span><i style="width:${complete ? 100 : 58 + index * 7}%"></i></span></div><b>◆ ${reward}</b><button type="button" data-claim-achievement="${title}" ${complete ? '' : 'disabled'}>${complete ? '领取' : '进行中'}</button></article>`).join('');
}

function settingsToggle(label, copy, key, checked = false) {
  return `<label class="pv-setting-row"><div><b>${label}</b><small>${copy}</small></div><input type="checkbox" data-setting-toggle="${key}" ${checked ? 'checked' : ''}><span class="pv-switch"></span></label>`;
}

function settingsTemplate() {
  return `<div class="pv-settings-layout">
    <nav class="pv-settings-nav" aria-label="设置分类">
      <button class="active" type="button" data-settings-tab="display" aria-controls="pv-settings-display" aria-selected="true">显示设置</button>
      <button type="button" data-settings-tab="motion" aria-controls="pv-settings-motion" aria-selected="false">体感设置</button>
      <button type="button" data-settings-tab="notifications" aria-controls="pv-settings-notifications" aria-selected="false">通知设置</button>
      <button type="button" data-settings-tab="privacy" aria-controls="pv-settings-privacy" aria-selected="false">账号与隐私</button>
      <button type="button" data-settings-tab="about" aria-controls="pv-settings-about" aria-selected="false">关于我们</button>
    </nav>
    <section class="pv-panel pv-settings-form" id="pv-settings-display" data-settings-panel="display">
      <div class="pv-settings-section-head"><div><span>DISPLAY</span><h3>显示与性能</h3></div><em>适用于当前设备</em></div>
      <div class="pv-setting-row"><div><b>显示模式</b><small>主窗口锁定尺寸；全屏仅可在此切换</small></div><div class="pv-segments" data-setting="windowMode"><button class="active" type="button" data-setting-value="windowed">固定窗口</button><button type="button" data-setting-value="fullscreen">全屏</button></div></div>
      <div class="pv-setting-row"><div><b>画面比例</b><small>选择固定窗口比例，不能拖动边框自由缩放</small></div><div class="pv-segments" data-setting="aspectRatio"><button class="active" type="button" data-setting-value="16:10">16:10</button><button type="button" data-setting-value="16:9">16:9</button></div></div>
      <div class="pv-setting-row"><div><b>界面缩放</b><small>调整文字和控件比例，不改变固定版式</small></div><div class="pv-segments" data-setting="uiScale"><button type="button" data-setting-value="90%">90%</button><button class="active" type="button" data-setting-value="100%">100%</button><button type="button" data-setting-value="110%">110%</button></div></div>
      <div class="pv-setting-row"><div><b>画面质量</b><small>高质量模式需要更高图形性能</small></div><div class="pv-segments" data-setting="quality"><button type="button">低</button><button type="button">中</button><button class="active" type="button">高</button></div></div>
      <div class="pv-setting-row"><div><b>帧率设置</b><small>实时训练建议使用 60 FPS 以上</small></div><div class="pv-segments" data-setting="fps"><button type="button">30</button><button type="button">60</button><button type="button">90</button><button class="active" type="button">120</button></div></div>
      <div class="pv-setting-row vertical"><div><b>界面主题</b><small>选择工作台主视觉主题</small></div><div class="pv-theme-options" data-setting="theme"><button class="active pv-theme-deep" type="button" data-setting-value="deep" aria-pressed="true"><i></i><span>深空紫</span></button><button class="pv-theme-star" type="button" data-setting-value="star" aria-pressed="false"><i></i><span>星河蓝</span></button><button class="pv-theme-aurora" type="button" data-setting-value="aurora" aria-pressed="false"><i></i><span>极光青</span></button><button class="pv-theme-arena" type="button" data-setting-value="arena" aria-pressed="false"><i></i><span>活力橙</span></button></div></div>
      ${settingsToggle('高对比度模式', '增强数据图表和控件边界', 'contrast')}
      ${settingsToggle('界面音效', '操作反馈和训练提示音', 'sound', true)}
      <button class="pv-primary" type="button" data-save-settings>保存显示设置</button>
    </section>
    <section class="pv-panel pv-settings-form" id="pv-settings-motion" data-settings-panel="motion" hidden>
      <div class="pv-settings-section-head"><div><span>MOTION</span><h3>体感识别</h3></div><em>本地实时处理</em></div>
      <div class="pv-setting-row"><div><b>识别灵敏度</b><small>标准模式兼顾动作响应与稳定性</small></div><div class="pv-segments" data-setting="sensitivity"><button type="button">舒缓</button><button class="active" type="button">标准</button><button type="button">灵敏</button></div></div>
      ${settingsToggle('镜像摄像头', '训练画面与镜子方向保持一致', 'mirror', true)}
      ${settingsToggle('显示骨架辅助线', '实时标注关键关节与动作范围', 'skeleton', true)}
      ${settingsToggle('自动校准站位', '进入训练前检测距离与全身入镜', 'autoCalibration', true)}
      ${settingsToggle('安全暂停', '人体丢失或异常动作时立即停止计分', 'safetyStop', true)}
      <button class="pv-primary" type="button" data-save-settings>保存体感设置</button>
    </section>
    <section class="pv-panel pv-settings-form" id="pv-settings-notifications" data-settings-panel="notifications" hidden>
      <div class="pv-settings-section-head"><div><span>NOTIFICATIONS</span><h3>提醒与通知</h3></div><em>按你的节奏训练</em></div>
      <label class="pv-setting-row"><div><b>每日训练时间</b><small>仅在开启训练提醒后生效</small></div><input class="pv-time-input" type="time" value="20:00" data-setting-input="reminderTime"></label>
      ${settingsToggle('每日训练提醒', '在设定时间提醒完成今日计划', 'trainingReminder', true)}
      ${settingsToggle('每周状态报告', '每周一生成身体趋势摘要', 'weeklyReport', true)}
      ${settingsToggle('成就与好友动态', '获得奖励或收到邀请时通知', 'achievementNotice', true)}
      <button class="pv-primary" type="button" data-save-settings>保存通知设置</button>
    </section>
    <section class="pv-panel pv-settings-form" id="pv-settings-privacy" data-settings-panel="privacy" hidden>
      <div class="pv-settings-section-head"><div><span>PRIVACY</span><h3>账号与隐私</h3></div><em>训练视频默认不上传</em></div>
      ${settingsToggle('保留本机训练记录', '用于趋势分析，可随时清除', 'localHistory', true)}
      ${settingsToggle('个性化训练建议', '使用本机历史状态调整计划', 'personalization', true)}
      ${settingsToggle('匿名诊断数据', '仅发送崩溃与性能信息，不包含图像', 'diagnostics')}
      <div class="pv-setting-actions"><button class="pv-secondary" type="button" data-settings-action="export">导出我的数据</button><button class="pv-secondary danger" type="button" data-settings-action="clear">清除本机记录</button></div>
      <button class="pv-primary" type="button" data-save-settings>保存隐私设置</button>
    </section>
    <section class="pv-panel pv-settings-form pv-settings-about" id="pv-settings-about" data-settings-panel="about" hidden>
      <div class="pv-settings-section-head"><div><span>ABOUT</span><h3>关于 PoseVerse</h3></div><em>版本 1.0.0</em></div>
      <div class="pv-about-hero"><img src="assets/img/poseverse-robot-v3.png" alt="PoseVerse 机器人伙伴"><div><b>姿态元境</b><span>AI 体感游戏健康智能体</span><p>通过本地姿态识别、可交互元境与游戏化训练，让每次真实动作都获得可见反馈。</p></div></div>
      <dl class="pv-about-grid"><div><dt>3D 引擎</dt><dd>Three.js · WebGL</dd></div><div><dt>姿态识别</dt><dd>MediaPipe Pose</dd></div><div><dt>数据策略</dt><dd>本地优先</dd></div><div><dt>模型状态</dt><dd>siMLPe 动作预测已加载</dd></div></dl>
      <div class="pv-setting-actions"><button class="pv-secondary" type="button" data-settings-action="licenses">开源许可</button><button class="pv-secondary" type="button" data-settings-action="updates">检查更新</button></div>
    </section>
  </div>`;
}

function templates() {
  return `
  <section class="pv-subpage" data-dashboard-page="training" hidden>
    ${pageHead('TRAINING CENTER', '训练中心', '从身体状态出发，选择适合今天的动作计划。', '<button class="pv-primary" type="button" data-dashboard-view="live">开始今日计划</button>')}
    <div class="pv-filter-row" role="tablist"><button class="active" data-dashboard-filter="全部训练">全部训练</button><button data-dashboard-filter="肩颈">肩颈训练</button><button data-dashboard-filter="核心">核心训练</button><button data-dashboard-filter="专项">专项训练</button></div>
    <div class="pv-training-layout"><div class="pv-training-grid">${trainingCards()}</div><aside class="pv-side-stack"><section class="pv-panel pv-today-plan"><span>今日训练计划</span><div class="pv-plan-figure pv-art-preview"></div><h3>肩颈舒展</h3><p>3 组 · 20 分钟 · 中低强度</p><div><b>20:00</b><small>预计消耗 220 kcal</small></div><button class="pv-primary" type="button" data-dashboard-view="live">开始训练</button></section><section class="pv-panel pv-mini-chart"><span>训练记录</span><svg viewBox="0 0 280 80" aria-label="近七天训练时长"><path d="M4 67 C42 56 47 65 82 44 S132 31 158 50 S211 19 276 26"/><path class="fill" d="M4 67 C42 56 47 65 82 44 S132 31 158 50 S211 19 276 26V80H4Z"/></svg><div><b>本周 128 分钟</b><small>比上周提升 18%</small></div></section></aside></div>
  </section>

  <section class="pv-subpage" data-dashboard-page="body" hidden>
    ${pageHead('BODY MAP', '身体图谱', '综合姿态识别结果与训练趋势，定位下一步提升重点。', '<button class="pv-secondary" type="button" data-launch-training="肩颈舒展">开始针对训练</button>')}
    <div class="pv-body-layout"><section class="pv-panel pv-body-radar"><div class="pv-panel-title"><h3>身体状态图谱</h3><span>当前综合 72</span></div><svg viewBox="0 0 360 320" role="img" aria-label="身体能力雷达图"><g class="grid"><polygon points="180,36 315,134 264,292 96,292 45,134"/><polygon points="180,78 274,146 238,256 122,256 86,146"/><polygon points="180,120 233,159 213,221 147,221 127,159"/></g><polygon class="value" points="180,62 278,148 232,249 126,257 81,149"/><g class="points"><circle cx="180" cy="62" r="6"/><circle cx="278" cy="148" r="6"/><circle cx="232" cy="249" r="6"/><circle cx="126" cy="257" r="6"/><circle cx="81" cy="149" r="6"/></g><g class="labels"><text x="180" y="24">肩颈 76</text><text x="300" y="138">平衡 72</text><text x="249" y="310">活动度 68</text><text x="62" y="310">稳定性 70</text><text x="7" y="138">核心 68</text></g><g class="person"><circle cx="180" cy="142" r="16"/><path d="M163 168Q180 154 197 168L203 211 191 235 190 276H177L172 235 169 276H156L158 232 150 210Z"/><path d="m159 174-31 39 10 8 31-30m32-17 31 39-10 8-31-30"/></g></svg><div class="pv-radar-actions"><button>灵活性</button><button>肌肉力量</button><button>稳定性</button></div></section><section class="pv-panel pv-body-trend"><div class="pv-panel-title"><h3>身体状态趋势</h3><div class="pv-filter-row compact"><button class="active">近 7 天</button><button>近 30 天</button></div></div><svg viewBox="0 0 620 220" role="img" aria-label="身体状态趋势图"><g class="chart-grid"><path d="M35 36h560M35 80h560M35 124h560M35 168h560"/></g><path class="chart-area" d="M35 152 C82 164 110 139 156 145 S230 82 279 116 S347 145 394 92 S478 110 520 73 S564 91 595 58V190H35Z"/><path class="chart-line" d="M35 152 C82 164 110 139 156 145 S230 82 279 116 S347 145 394 92 S478 110 520 73 S564 91 595 58"/><g class="chart-dots"><circle cx="35" cy="152" r="5"/><circle cx="156" cy="145" r="5"/><circle cx="279" cy="116" r="5"/><circle cx="394" cy="92" r="5"/><circle cx="520" cy="73" r="5"/><circle cx="595" cy="58" r="7"/></g></svg><div class="pv-body-callout"><img src="assets/img/poseverse-robot-v3.png" alt="PoseVerse 助手"/><div><b>身体图谱解读</b><p>肩颈活动度持续提升，核心稳定仍是当前最有价值的训练方向。建议保持低冲击训练，并增加 5 分钟平衡激活。</p></div></div></section></div>
  </section>

  <section class="pv-subpage" data-dashboard-page="games" hidden>
    ${pageHead('GAME CENTER', '游戏中心', '将动作训练放进完整关卡，通过反馈、评分和成长持续提升。', '<button class="pv-secondary" type="button" data-dashboard-view="friends">好友排行</button>')}
    <div class="pv-filter-row" role="tablist"><button class="active" data-game-filter="全部">全部</button><button data-game-filter="推荐">推荐</button><button data-game-filter="竞技">竞技</button><button data-game-filter="训练">专项训练</button></div>
    <div class="pv-game-grid">${gameCards()}</div>
  </section>

  <section class="pv-subpage" data-dashboard-page="game-detail" hidden>
    <button class="pv-back" type="button" data-dashboard-view="games">‹ 返回游戏中心</button>
    <div class="pv-game-detail-hero"><div class="pv-detail-copy"><span>全身运动 · AI 难度自适应</span><h2 id="pv-game-detail-title">拳击对战</h2><p id="pv-game-detail-copy">用格挡、闪避和连续出拳完成节奏挑战，系统会根据动作质量自动调节速度。</p><div class="pv-detail-tags" id="pv-game-detail-tags"><b>反应训练</b><b>上肢力量</b><b>1-2 人</b></div><div class="pv-rating">★★★★<i>☆</i> <small>4.8 · 2.1 万次训练</small></div><button class="pv-primary" type="button" id="pv-detail-start" data-launch-training="拳击对战" data-start-boxing>开始游戏</button><div class="pv-current-look"><img data-character-outfit src="assets/img/poseverse-boy-v1.png" alt="当前装备角色"/><div><small>当前装备</small><b data-current-outfit-name>云端训练服</b></div><button type="button" data-dashboard-view="wardrobe">换装</button></div></div><div class="pv-detail-character pv-art-boxing" id="pv-game-detail-art" role="img" aria-label="拳击对战场景"></div></div>
  </section>

  <section class="pv-subpage pv-boxing-page" data-dashboard-page="boxing" hidden>
    <div class="boxing-game" data-boxing-game tabindex="-1" aria-label="PoseVerse 体感拳击对战">
      <canvas class="boxing-scene-canvas" data-boxing-canvas></canvas>
      <div class="boxing-scene-shade" aria-hidden="true"></div>
      <header class="boxing-hud-top">
        <div class="boxing-round-block"><span>回合</span><b data-boxing-round>1/3</b><strong data-boxing-time>02:00</strong></div>
        <div class="boxing-guard-block"><span>对手防御</span><progress max="100" value="100" aria-label="对手防御值"></progress></div>
        <div class="boxing-score-block"><span>得分</span><b data-boxing-score>0</b><button type="button" data-boxing-pause aria-label="暂停拳击回合" title="暂停"><i data-lucide="pause" aria-hidden="true"></i></button></div>
      </header>
      <section class="boxing-cue" aria-live="polite">
        <span>注意来拳方向</span><b data-boxing-cue>向左闪避</b><progress max="100" value="100" aria-label="动作剩余时间"></progress>
      </section>
      <aside class="boxing-pose-panel" data-boxing-tracking-state>
        <canvas data-boxing-pose-canvas aria-label="实时身体关键点预览"></canvas>
        <div><b data-boxing-tracking>等待入镜</b><span>肩腕追踪</span><span data-boxing-prediction>未来姿态模型预热中</span></div>
      </aside>
      <div class="boxing-safety-hint"><span data-boxing-hint>膝盖微屈 · 保持呼吸</span></div>
      <aside class="boxing-performance">
        <div><span>体力</span><progress max="100" value="100" aria-label="玩家体力"></progress></div>
        <b>连击 <strong data-boxing-combo>x0</strong></b>
        <span>出拳准确率 <em data-boxing-accuracy>100%</em></span>
      </aside>
      <div class="boxing-feedback" aria-hidden="true"><b>命中</b></div>

      <div class="boxing-overlay boxing-ready" data-boxing-overlay="ready">
        <div class="boxing-overlay-panel">
          <span>POSEVERSE BOXING</span><h2>全景实战擂台</h2><p>正对摄像头站立，保持头部、肩部、肘部与手腕完整入镜。系统仅在本地处理姿态关键点。</p>
          <div class="boxing-action-guide"><span><b>A / D</b> 左右闪避</span><span><b>J / K</b> 左右直拳</span><span><b>Space</b> 高位格挡</span></div>
          <div class="boxing-overlay-actions"><button class="pv-primary" type="button" data-boxing-start="camera"><i data-lucide="camera" aria-hidden="true"></i>启用摄像头</button><button class="pv-secondary" type="button" data-boxing-start="demo"><i data-lucide="keyboard" aria-hidden="true"></i>键盘试玩</button><button class="pv-secondary" type="button" data-boxing-exit>返回游戏中心</button></div>
          <small data-boxing-loading-copy>3D 擂台加载完成后即可开始</small>
        </div>
      </div>
      <div class="boxing-overlay" data-boxing-overlay="pause" hidden>
        <div class="boxing-overlay-panel"><span>ROUND PAUSED</span><h2>回合已暂停</h2><p>计时、动作输入和对手提示均已停止。</p><div class="boxing-overlay-actions"><button class="pv-primary" type="button" data-boxing-pause><i data-lucide="play" aria-hidden="true"></i>继续</button><button class="pv-secondary" type="button" data-boxing-restart><i data-lucide="rotate-ccw" aria-hidden="true"></i>重新开始</button><button class="pv-secondary" type="button" data-boxing-exit>退出回合</button></div></div>
      </div>
      <div class="boxing-overlay" data-boxing-overlay="result" hidden>
        <div class="boxing-overlay-panel boxing-result-panel"><span>ROUND COMPLETE</span><h2>本回合完成</h2><div class="boxing-result-metrics"><div><span>得分</span><b data-boxing-result-score>0</b></div><div><span>准确率</span><b data-boxing-result-accuracy>0%</b></div><div><span>最高连击</span><b data-boxing-result-combo>x0</b></div></div><div class="boxing-overlay-actions"><button class="pv-primary" type="button" data-boxing-restart>再来一回合</button><button class="pv-secondary" type="button" data-boxing-exit>返回游戏中心</button></div></div>
      </div>
      <div class="boxing-overlay" data-boxing-overlay="camera-error" hidden>
        <div class="boxing-overlay-panel"><span>CAMERA CHECK</span><h2>摄像头暂不可用</h2><p data-boxing-loading-copy>请检查权限和网络，也可以先使用键盘完成试玩。</p><div class="boxing-overlay-actions"><button class="pv-primary" type="button" data-boxing-start="camera">重新连接</button><button class="pv-secondary" type="button" data-boxing-start="demo">键盘试玩</button><button class="pv-secondary" type="button" data-boxing-exit>退出</button></div></div>
      </div>
      <div class="boxing-overlay" data-boxing-overlay="error" hidden><div class="boxing-overlay-panel"><span>3D ASSET ERROR</span><h2>拳击场景加载失败</h2><p>请确认本地 3D 资产完整后重试。</p><button class="pv-secondary" type="button" data-boxing-exit>返回游戏中心</button></div></div>
    </div>
  </section>

  <section class="pv-subpage" data-dashboard-page="live" hidden>
    ${pageHead('LIVE TRAINING', '综合伸展训练', '摄像头启动后，动作骨架、完成度和身体状态会在本地实时更新。', '<button class="pv-secondary" type="button" data-dashboard-view="training">退出预览</button>')}
    <div class="pv-live-layout"><section class="pv-live-stage"><div class="pv-live-scene"><span class="pv-live-timer">00:45<small>剩余时间</small></span><span class="pv-live-score">86<small>动作评分</small></span><div class="pv-live-person"></div><div class="pv-live-rings"></div><div class="pv-live-hologram"></div></div><div class="pv-live-caption"><div><span>当前动作</span><h3>出拳伸展</h3><p>保持核心稳定，手腕与肩部在同一水平线。</p></div><button class="pv-primary" type="button" data-launch-training="忍者对决">启动实时识别</button></div></section><aside class="pv-side-stack"><section class="pv-panel pv-pose-guide"><span>动作提示</span><div class="pv-skeleton-preview"><i></i></div><h3>出拳</h3><p>肩部放松 · 肘部自然伸展</p></section><section class="pv-panel pv-progress-panel"><div><span>训练进度</span><b>62%</b></div><progress max="100" value="62"></progress><small>完成本组后进入左右平衡训练</small></section></aside></div>
  </section>

  <section class="pv-subpage pv-celebration-page" data-dashboard-page="completion" hidden>
    <div class="pv-celebration"><span>TRAINING COMPLETE</span><h2>本次评分 <b>92</b><small>分</small></h2><div class="pv-stars">★★★</div><p>超过了 85% 的玩家，动作稳定性和肩颈活动度均有提升。</p><img src="assets/img/poseverse-robot-v3.png" alt="庆祝完成训练的机器人"/><div class="pv-score-metrics"><div><span>训练时长</span><b>00:30:15</b></div><div><span>消耗</span><b>220 kcal</b></div><div><span>动作次数</span><b>128 次</b></div><div><span>动作完成率</span><b>92%</b></div></div><div class="pv-celebration-actions"><button class="pv-secondary" type="button" data-dashboard-view="live">再来一次</button><button class="pv-primary" type="button" data-dashboard-view="reports">查看完整报告</button></div></div>
  </section>

  <section class="pv-subpage" data-dashboard-page="reports" hidden>
    ${pageHead('TRAINING REPORT', '训练报告', '查看每次训练质量、身体趋势和长期成长记录。', '<button class="pv-primary" type="button" data-dashboard-view="completion">查看最近反馈</button>')}
    <div class="pv-report-tabs pv-filter-row"><button class="active">概览</button><button>动作分析</button><button>体能变化</button><button>历史记录</button></div>
    <div class="pv-report-grid"><section class="pv-panel pv-score-ring"><span>综合评分</span><div><b>92</b><small>优秀</small></div><p>本周平均 88 · 上升 4 分</p></section><section class="pv-panel pv-report-chart"><div class="pv-panel-title"><h3>本次训练数据</h3><span>动作数 128</span></div><svg viewBox="0 0 560 210"><g class="chart-grid"><path d="M22 40h520M22 85h520M22 130h520M22 175h520"/></g><path class="orange-line" d="M22 162 C84 146 110 154 162 119 S256 142 302 104 S396 124 438 78 S508 96 542 55"/><path class="chart-line" d="M22 138 C74 126 121 143 168 108 S261 102 310 79 S403 101 451 61 S507 75 542 42"/></svg><div class="pv-chart-legend"><span><i></i>动作完成率 92%</span><span><i></i>稳定性 86%</span></div></section><section class="pv-panel pv-report-table"><div class="pv-panel-title"><h3>动作表现 TOP5</h3><span>完整记录 ›</span></div><ol><li><b>肩颈舒展</b><span>完成率 98%</span><em>★★★★★</em></li><li><b>左右出拳</b><span>完成率 95%</span><em>★★★★★</em></li><li><b>核心侧倾</b><span>完成率 92%</span><em>★★★★☆</em></li><li><b>平衡保持</b><span>完成率 88%</span><em>★★★★☆</em></li><li><b>节奏踏步</b><span>完成率 84%</span><em>★★★★☆</em></li></ol></section></div>
  </section>

  <section class="pv-subpage" data-dashboard-page="devices" hidden>
    ${pageHead('DEVICE CENTER', '设备管理', '管理摄像头、穿戴设备和训练配件连接状态。', '<button class="pv-secondary" type="button" data-device-scan>扫描设备</button>')}
    <div class="pv-device-layout"><section class="pv-panel pv-device-list"><h3>我的设备</h3><button class="active" data-device-select="Pose Camera Pro"><span class="pv-device-icon camera"></span><div><b>Pose Camera Pro</b><small>主训练摄像头</small></div><em>已连接</em></button><button data-device-select="Pose Band 2"><span class="pv-device-icon band"></span><div><b>Pose Band 2</b><small>手腕动作追踪</small></div><em>未连接</em></button><button data-device-select="Pose Mat"><span class="pv-device-icon mat"></span><div><b>Pose Mat</b><small>足底压力检测</small></div><em>已连接</em></button><button data-device-select="Pose Glove"><span class="pv-device-icon glove"></span><div><b>Pose Glove</b><small>手势增强设备</small></div><em>未连接</em></button></section><section class="pv-panel pv-device-detail"><span>Pose Camera Pro</span><div class="pv-camera-product"><i></i></div><div class="pv-device-battery"><span>电量</span><b>78%</b><progress max="100" value="78"></progress></div><div class="pv-device-specs"><div><small>分辨率</small><b>1080P</b></div><div><small>帧率</small><b>60 FPS</b></div><div><small>连接</small><b>USB-C</b></div></div><button class="pv-primary" type="button" data-device-toggle="Pose Camera Pro">设备设置</button></section></div>
  </section>

  <section class="pv-subpage" data-dashboard-page="store" hidden>
    ${pageHead('METAVERSE STORE', '元境商城', '用训练获得的金币解锁服装、伙伴和元境收藏品。', '<button class="pv-secondary" type="button" data-dashboard-view="wardrobe">我的装扮</button>')}
    <div class="pv-store-toolbar"><div class="pv-filter-row" role="tablist" aria-label="商城分类"><button class="active" type="button" data-store-filter="all">全部</button><button type="button" data-store-filter="outfit">角色服装</button><button type="button" data-store-filter="partner">互动伙伴</button><button type="button" data-store-filter="collectible">贴片挂饰</button></div><div class="pv-store-wallet" aria-label="商城余额"><span>金币 <b data-wallet-coins>1250</b></span><span>晶石 <b data-wallet-gems>578</b></span></div></div>
    <div class="pv-store-grid">${storeCards()}</div>
  </section>

  <section class="pv-subpage" data-dashboard-page="wardrobe" hidden>
    ${pageHead('WARDROBE', '角色装扮', '选择训练角色外观，装备后会同步到个人中心和游戏准备页。', '<button class="pv-secondary" type="button" data-dashboard-view="store">返回商城</button>')}
    <div class="pv-wardrobe-layout"><section class="pv-avatar-stage"><div class="pv-avatar-viewport"><canvas class="pv-wardrobe-model" data-wardrobe-model aria-label="当前试穿服装三维预览"></canvas><img class="pv-avatar-character pv-avatar-fallback" data-character-outfit src="assets/img/poseverse-boy-v1.png" alt="当前试穿角色"/><span class="pv-model-loading" data-outfit-loading>正在载入 3D 服装模型</span><small class="pv-model-hint">拖动旋转查看模型</small></div><div class="pv-avatar-caption"><span data-outfit-status>当前装备</span><h3 data-outfit-name>云端训练服</h3><p data-outfit-description>轻量短袖训练套装，适合赛车、节奏和全身体感训练。</p></div></section><section class="pv-panel pv-wardrobe-panel"><div class="pv-wardrobe-panel-head"><div><span>OUTFIT COLLECTION</span><h3>三套真实模型</h3></div><b data-wardrobe-count>1 / ${OUTFIT_ITEMS.length}</b></div><div class="pv-wardrobe-grid">${wardrobeCards()}</div><button class="pv-primary pv-save-look" type="button" data-save-look>保存并装备</button></section></div>
  </section>

  <section class="pv-subpage" data-dashboard-page="friends" hidden>
    ${pageHead('SOCIAL & RANKING', '好友与排行榜', '邀请好友共同训练，查看本周活力排行。', '<button class="pv-primary" type="button" data-add-friend>添加好友</button>')}
    <div class="pv-social-layout"><section class="pv-panel pv-friend-list"><div class="pv-panel-title"><h3>好友列表</h3><span>5 位好友</span></div><ul>${friendsRows()}</ul></section><section class="pv-panel pv-ranking"><div class="pv-panel-title"><h3>本周排行榜</h3><span>总活力</span></div><ol><li><em>1</em><span class="pv-avatar pv-avatar-1">云</span><div><b>云端追风者</b><small>连续 12 天</small></div><strong>12990</strong></li><li><em>2</em><span class="pv-avatar pv-avatar-2">星</span><div><b>星月小王子</b><small>连续 9 天</small></div><strong>11290</strong></li><li class="me"><em>3</em><span class="pv-avatar">P</span><div><b>元境玩家</b><small>连续 7 天</small></div><strong>9850</strong></li><li><em>4</em><span class="pv-avatar pv-avatar-4">健</span><div><b>健身小王子</b><small>连续 6 天</small></div><strong>8750</strong></li></ol><p>距离第 2 名还差 <b>1440</b> 活力</p></section></div>
  </section>

  <section class="pv-subpage" data-dashboard-page="achievements" hidden>
    ${pageHead('ACHIEVEMENTS', '成就系统', '完成训练目标，积累成就点数并解锁元境奖励。', '<button class="pv-secondary" type="button" data-dashboard-view="profile">查看个人中心</button>')}
    <div class="pv-achievement-layout"><section class="pv-panel pv-achievement-score"><span>我的成就点</span><b>1250</b><div class="pv-gem-emblem"><i></i></div><p>已解锁 12 / 30 项成就</p></section><div class="pv-achievement-list">${achievementRows()}</div></div>
  </section>

  <section class="pv-subpage" data-dashboard-page="settings" hidden>
    ${pageHead('SETTINGS', '设置中心', '调整显示、体感识别、声音与账号偏好。', '<button class="pv-secondary" type="button" data-dashboard-action="logout">退出登录</button>')}
    ${settingsTemplate()}
  </section>

  <section class="pv-subpage" data-dashboard-page="profile" hidden>
    ${pageHead('PLAYER PROFILE', '个人中心', '查看个人档案、训练数据和最近获得的成就。', '<button class="pv-secondary" type="button" data-dashboard-view="settings">账号设置</button>')}
    <div class="pv-profile-layout"><section class="pv-panel pv-profile-summary"><div class="pv-profile-avatar">P</div><div><h2 id="pv-profile-name">元境玩家</h2><span>Lv.18 · 2345 / 3500</span><progress max="3500" value="2345"></progress></div><div class="pv-profile-actions"><button title="角色装扮" data-dashboard-view="wardrobe">装扮</button><button title="好友" data-dashboard-view="friends">好友</button><button title="成就" data-dashboard-view="achievements">成就</button></div></section><section class="pv-profile-stage"><img class="pv-profile-character" data-character-outfit src="assets/img/poseverse-boy-v1.png" alt="当前装备角色"/><img src="assets/img/poseverse-robot-v3.png" alt="PoseVerse 机器人伙伴"/><span class="pv-profile-outfit-label">当前装备 · <b data-current-outfit-name>云端训练服</b></span></section><section class="pv-panel pv-profile-stats"><h3>我的数据</h3><div><span>累计训练<b>28h 35m</b></span><span>累计消耗<b>11650 kcal</b></span><span>完成训练<b>156 次</b></span></div><h3>最近成就</h3><div class="pv-badge-row"><i>1</i><i>7</i><i>20</i><i>6</i><i>★</i></div></section></div>
  </section>`;
}

function loginTemplate() {
  return `<section class="pv-login-layer" data-dashboard-login hidden><div class="pv-login-scene"><div class="pv-login-brand"><span class="poseverse-orb"></span><h1>PoseVerse</h1><b>姿态元境</b><p>AI 体感游戏健康智能体</p></div><div class="pv-login-island"></div><img src="assets/img/poseverse-robot-v3.png" alt="PoseVerse 机器人"/></div><form class="pv-login-form"><span>WELCOME BACK</span><h2>进入你的元境</h2><p>连接身体状态，继续今天的训练与成长。</p><label>账号<input name="account" autocomplete="username" placeholder="输入手机号或用户名" required></label><label>密码<input name="password" type="password" autocomplete="current-password" placeholder="输入密码" required></label><div class="pv-login-options"><label><input type="checkbox" checked> 记住我</label><button type="button">忘记密码</button></div><button class="pv-primary" type="submit">登录</button><button class="pv-secondary" type="button" data-demo-login>游客体验</button></form></section>`;
}

export function bindDashboardPages({ pose = null, video = null } = {}) {
  const root = document.querySelector('[data-home-dashboard]');
  const main = root?.querySelector('#dashboard-main');
  if (!root || !main || root.dataset.pagesBound === 'true') return;
  root.dataset.pagesBound = 'true';
  main.insertAdjacentHTML('beforeend', templates());
  main.querySelector('.pv-body-callout')?.insertAdjacentHTML('beforebegin', '<div class="pv-body-metrics"><span>肩颈灵活度<b>76</b><i style="width:76%"></i></span><span>核心稳定<b>68</b><i style="width:68%"></i></span><span>左右平衡<b>72</b><i style="width:72%"></i></span><span>恢复指数<b>81</b><i style="width:81%"></i></span></div>');
  root.insertAdjacentHTML('beforeend', loginTemplate());

  const originalChildren = [...main.children].filter((child) => !child.classList.contains('pv-subpage'));
  const pages = [...main.querySelectorAll('[data-dashboard-page]')];
  const login = root.querySelector('[data-dashboard-login]');
  let currentView = 'overview';
  let boxingController = null;
  let boxingControllerPromise = null;
  let pendingBoxingStartMode = null;
  let wardrobeViewer = null;
  let wardrobeViewerPromise = null;
  let commerceState = normalizeCommerceState(readStorage(STORAGE_KEYS.commerce, DEFAULT_COMMERCE_STATE));
  let wardrobeState = normalizeWardrobeState(readStorage(STORAGE_KEYS.wardrobe, DEFAULT_WARDROBE_STATE), commerceState);

  writeStorage(STORAGE_KEYS.commerce, commerceState);
  writeStorage(STORAGE_KEYS.wardrobe, wardrobeState);

  const announce = (message) => {
    const toast = root.querySelector('.dashboard-toast');
    const text = toast?.querySelector('span');
    if (!toast || !text) return;
    text.textContent = message;
    toast.hidden = false;
    toast.classList.add('show');
    clearTimeout(announce.timer);
    announce.timer = setTimeout(() => { toast.hidden = true; }, 2200);
  };

  const updateCurrency = () => {
    commerceState = normalizeCommerceState(readStorage(STORAGE_KEYS.commerce, DEFAULT_COMMERCE_STATE));
    const gem = root.querySelector('.dashboard-currency.gem b');
    const coin = root.querySelector('.dashboard-currency:not(.gem) b');
    if (gem) gem.textContent = String(commerceState.gems);
    if (coin) coin.textContent = String(commerceState.coins);
    root.querySelectorAll('[data-wallet-gems]').forEach((element) => { element.textContent = String(commerceState.gems); });
    root.querySelectorAll('[data-wallet-coins]').forEach((element) => { element.textContent = String(commerceState.coins); });
  };

  const applyEquippedOutfit = () => {
    wardrobeState = normalizeWardrobeState(readStorage(STORAGE_KEYS.wardrobe, DEFAULT_WARDROBE_STATE), commerceState);
    const outfit = findOutfit(wardrobeState.equipped);
    root.querySelectorAll('[data-character-outfit]').forEach((image) => {
      if (image.closest('.pv-avatar-stage')) return;
      image.src = outfit.asset;
      image.alt = `当前装备：${outfit.name}`;
    });
    root.querySelectorAll('[data-current-outfit-name]').forEach((element) => { element.textContent = outfit.name; });
  };

  const applyWardrobePreview = () => {
    wardrobeState = normalizeWardrobeState(readStorage(STORAGE_KEYS.wardrobe, DEFAULT_WARDROBE_STATE), commerceState);
    const outfit = findOutfit(wardrobeState.preview);
    const owned = commerceState.owned.includes(outfit.id);
    const equipped = wardrobeState.equipped === outfit.id;
    const canvas = root.querySelector('[data-wardrobe-model]');
    const fallback = root.querySelector('.pv-avatar-stage [data-character-outfit]');
    const loading = root.querySelector('[data-outfit-loading]');
    if (fallback) {
      fallback.src = outfit.asset;
      fallback.alt = `正在试穿：${outfit.name}`;
      fallback.hidden = false;
    }
    if (canvas && outfit.model) {
      loading?.removeAttribute('hidden');
      if (loading) loading.textContent = '正在载入 3D 服装模型';
      canvas.dataset.state = 'loading';
      if (!wardrobeViewerPromise) {
        wardrobeViewerPromise = import('./wardrobe-model-viewer.js?v=20260814-framing-1').then(({ WardrobeModelViewer }) => {
          wardrobeViewer = new WardrobeModelViewer(canvas);
          return wardrobeViewer;
        });
      }
      void wardrobeViewerPromise.then((viewer) => viewer.setModel(outfit.model)).then(() => {
        canvas.dataset.state = 'ready';
        if (fallback) fallback.hidden = true;
        loading?.setAttribute('hidden', '');
      }).catch((error) => {
        canvas.dataset.state = 'error';
        if (loading) loading.textContent = '3D 模型载入失败，已显示静态预览';
        console.error('装扮模型载入失败', error);
      });
    }
    const name = root.querySelector('[data-outfit-name]');
    const description = root.querySelector('[data-outfit-description]');
    const status = root.querySelector('[data-outfit-status]');
    const save = root.querySelector('[data-save-look]');
    if (name) name.textContent = outfit.name;
    if (description) description.textContent = outfit.description;
    if (status) status.textContent = equipped ? '当前装备' : owned ? '正在试穿' : '未解锁 · 试穿预览';
    if (save) {
      save.disabled = equipped;
      save.dataset.outfitId = outfit.id;
      save.textContent = equipped ? '当前已装备' : owned ? '保存并装备' : '前往商城解锁';
    }
  };

  const renderStore = () => {
    const grid = root.querySelector('.pv-store-grid');
    if (grid) grid.innerHTML = storeCards();
    updateCurrency();
  };

  const renderWardrobe = () => {
    const grid = root.querySelector('.pv-wardrobe-grid');
    if (grid) grid.innerHTML = wardrobeCards();
    const count = root.querySelector('[data-wardrobe-count]');
    if (count) count.textContent = `${OUTFIT_ITEMS.filter((item) => commerceState.owned.includes(item.id)).length} / ${OUTFIT_ITEMS.length}`;
    applyWardrobePreview();
    applyEquippedOutfit();
  };

  const navLabelForView = (view) => {
    if (view === 'training' || view === 'live') return '训练中心';
    if (view === 'games' || view === 'game-detail' || view === 'boxing') return '游戏';
    if (view === 'body') return '身体图谱';
    if (view === 'reports' || view === 'completion') return '训练报告';
    if (view === 'devices') return '我的设备';
    if (view === 'store' || view === 'wardrobe') return '元境商城';
    if (view === 'settings') return '设置';
    return view === 'overview' ? '元境首页' : '';
  };

  const ensureBoxingController = () => {
    if (boxingController) return Promise.resolve(boxingController);
    if (!boxingControllerPromise) {
      boxingControllerPromise = import('./boxing-game.js').then(({ BoxingGameController }) => {
        boxingController = new BoxingGameController({ root, pose, video, onExit: () => showPage('games') });
        window.lucide?.createIcons?.({ attrs: { 'stroke-width': 2 } });
        return boxingController;
      });
    }
    return boxingControllerPromise;
  };

  const showPage = (requested, { history = true } = {}) => {
    const view = resolveDashboardView(requested);
    const previousView = currentView;
    currentView = view;
    const overview = view === 'overview';
    originalChildren.forEach((child) => { child.hidden = !overview; });
    pages.forEach((page) => { page.hidden = page.dataset.dashboardPage !== view; });
    main.classList.toggle('is-subpage', !overview);
    root.classList.toggle('has-subpage', !overview);
    root.classList.toggle('is-session-view', view === 'live' || view === 'completion' || view === 'boxing');
    root.classList.toggle('is-boxing-view', view === 'boxing');
    main.scrollTop = 0;
    const navLabel = navLabelForView(view);
    root.querySelectorAll('.dashboard-nav-item').forEach((item) => {
      const active = Boolean(navLabel) && item.dataset.homeNav === navLabel;
      item.classList.toggle('active', active);
      if (active) item.setAttribute('aria-current', 'page'); else item.removeAttribute('aria-current');
    });
    if (history) window.history.replaceState(null, '', view === 'overview' ? `${location.pathname}${location.search}` : `#${view}`);
    const definition = PAGE_DEFINITIONS.find((page) => page.id === view);
    document.title = `${definition?.label || 'PoseVerse'} · 姿态元境`;
    if (view === 'store') renderStore();
    if (view === 'wardrobe') renderWardrobe();
    if (previousView === 'boxing' && view !== 'boxing') boxingController?.leave?.();
    if (view === 'boxing' && previousView !== 'boxing') {
      void ensureBoxingController().then(async (controller) => {
        await controller.enter();
        if (!pendingBoxingStartMode) return;
        const startMode = pendingBoxingStartMode;
        pendingBoxingStartMode = null;
        await controller.start(startMode);
      });
    }
    window.dispatchEvent(new CustomEvent('poseverse:dashboard-view', { detail: { view } }));
  };

  window.lucide?.createIcons?.({ attrs: { 'stroke-width': 2 } });

  const showLogin = () => {
    login.hidden = false;
    root.classList.add('login-visible');
    window.history.replaceState(null, '', '#login');
    document.title = '登录 · PoseVerse 姿态元境';
  };

  const hideLogin = (name = '') => {
    login.hidden = true;
    root.classList.remove('login-visible');
    if (name) {
      const profileName = root.querySelector('#pv-profile-name');
      if (profileName) profileName.textContent = name;
    }
    showPage('overview');
    announce('已进入姿态元境');
  };

  window.addEventListener('poseverse:dashboard-navigate', (event) => showPage(event.detail?.label));
  window.addEventListener('poseverse:dashboard-tab', (event) => showPage(event.detail?.label));
  window.addEventListener('poseverse:launch-boxing', (event) => {
    pendingBoxingStartMode = event.detail?.demo || event.detail?.controlMode === 'keyboard' ? 'demo' : 'camera';
    showPage('boxing');
  });
  window.addEventListener('hashchange', () => {
    const view = location.hash.slice(1);
    if (view === 'login') showLogin();
    else if (PAGE_IDS.has(view)) showPage(view, { history: false });
  });

  root.addEventListener('click', async (event) => {
    const viewButton = event.target.closest('[data-dashboard-view]');
    if (viewButton) {
      if (viewButton.dataset.gameTitle) {
        const game = gameItems.find((item) => item.title === viewButton.dataset.gameTitle) || gameItems[4];
        const title = root.querySelector('#pv-game-detail-title');
        const copy = root.querySelector('#pv-game-detail-copy');
        const tags = root.querySelector('#pv-game-detail-tags');
        const art = root.querySelector('#pv-game-detail-art');
        const start = root.querySelector('#pv-detail-start');
        if (title) title.textContent = game.title;
        if (copy) copy.textContent = game.detail;
        if (tags) tags.innerHTML = game.tags.map((tag) => `<b>${tag}</b>`).join('');
        if (art) {
          art.className = `pv-detail-character pv-art-${game.art}`;
          art.setAttribute('aria-label', `${game.title}场景`);
        }
        if (start) start.dataset.launchTraining = game.chapter;
        if (start) start.dataset.gameTitle = game.title;
        if (start) start.toggleAttribute('data-start-boxing', game.art === 'boxing');
      }
      showPage(viewButton.dataset.dashboardView);
      return;
    }

    const filter = event.target.closest('[data-dashboard-filter], [data-game-filter]');
    if (filter) {
      filter.parentElement.querySelectorAll('button').forEach((button) => button.classList.toggle('active', button === filter));
      if (filter.dataset.gameFilter) {
        root.querySelectorAll('.pv-game-card').forEach((card) => {
          card.hidden = filter.dataset.gameFilter !== '全部' && card.dataset.gameCategory !== filter.dataset.gameFilter;
        });
      }
      return;
    }

    const settingsTab = event.target.closest('[data-settings-tab]');
    if (settingsTab) {
      const target = settingsTab.dataset.settingsTab;
      root.querySelectorAll('[data-settings-tab]').forEach((button) => {
        const active = button === settingsTab;
        button.classList.toggle('active', active);
        button.setAttribute('aria-selected', String(active));
      });
      root.querySelectorAll('[data-settings-panel]').forEach((panel) => {
        panel.hidden = panel.dataset.settingsPanel !== target;
      });
      announce(`已切换到${settingsTab.textContent.trim()}`);
      return;
    }

    const storeFilter = event.target.closest('[data-store-filter]');
    if (storeFilter) {
      const category = storeFilter.dataset.storeFilter;
      storeFilter.parentElement.querySelectorAll('button').forEach((button) => button.classList.toggle('active', button === storeFilter));
      root.querySelectorAll('[data-store-category]').forEach((card) => {
        card.hidden = category !== 'all' && card.dataset.storeCategory !== category;
      });
      return;
    }

    const localTab = event.target.closest('.pv-filter-row button');
    if (localTab) {
      localTab.parentElement.querySelectorAll('button').forEach((button) => button.classList.toggle('active', button === localTab));
      announce(`已切换到${localTab.textContent.trim()}`);
      return;
    }

    const launch = event.target.closest('[data-launch-training]');
    if (launch) {
      const selectedGame = launch.dataset.gameTitle || launch.dataset.launchTraining || '今日训练';
      sessionStorage.setItem('poseverse-preferred-chapter', launch.dataset.launchTraining || selectedGame);
      sessionStorage.setItem('poseverse-selected-game', selectedGame);
      announce('正在进入状态校验与训练准备');
      setTimeout(() => window.__startStatus?.(), 240);
      return;
    }

    const buy = event.target.closest('[data-buy-item]');
    if (buy) {
      const result = purchaseStoreItem(readStorage(STORAGE_KEYS.commerce, DEFAULT_COMMERCE_STATE), buy.dataset.buyItem);
      if (!result.ok) {
        announce(result.reason === 'insufficient' ? '余额不足，完成训练可以获得更多金币' : '该商品已在收藏中');
        return;
      }
      commerceState = result.commerce;
      writeStorage(STORAGE_KEYS.commerce, commerceState);
      if (result.item.category === 'outfit') {
        wardrobeState = normalizeWardrobeState({ ...wardrobeState, preview: result.item.id }, commerceState);
        writeStorage(STORAGE_KEYS.wardrobe, wardrobeState);
      }
      renderStore();
      renderWardrobe();
      announce(`已解锁${result.item.name}${result.item.category === 'outfit' ? '，可以立即试穿' : ''}`);
      return;
    }

    const tryItem = event.target.closest('[data-try-item]');
    if (tryItem) {
      const item = findStoreItem(tryItem.dataset.tryItem);
      if (item?.category === 'outfit') {
        wardrobeState = normalizeWardrobeState({ ...wardrobeState, preview: item.id }, commerceState);
        writeStorage(STORAGE_KEYS.wardrobe, wardrobeState);
        showPage('wardrobe');
      }
      return;
    }

    const previewOutfit = event.target.closest('[data-preview-outfit]');
    if (previewOutfit) {
      const item = findOutfit(previewOutfit.dataset.previewOutfit);
      wardrobeState = normalizeWardrobeState({ ...wardrobeState, preview: item.id }, commerceState);
      writeStorage(STORAGE_KEYS.wardrobe, wardrobeState);
      renderWardrobe();
      announce(commerceState.owned.includes(item.id) ? `正在试穿${item.name}` : `${item.name}尚未解锁，可以试穿预览`);
      return;
    }

    const device = event.target.closest('[data-device-select]');
    if (device) {
      root.querySelectorAll('[data-device-select]').forEach((button) => button.classList.toggle('active', button === device));
      const title = root.querySelector('.pv-device-detail > span');
      if (title) title.textContent = device.dataset.deviceSelect;
      return;
    }

    if (event.target.closest('[data-device-scan]')) { announce('扫描完成，发现 2 个可连接设备'); return; }
    if (event.target.closest('[data-device-toggle]')) { announce('设备参数已同步'); return; }
    const saveLook = event.target.closest('[data-save-look]');
    if (saveLook) {
      const result = equipOutfit(wardrobeState, saveLook.dataset.outfitId, commerceState);
      if (!result.ok) {
        sessionStorage.setItem('poseverse-shop-focus', result.item.id);
        showPage('store');
        const card = root.querySelector(`[data-store-item="${result.item.id}"]`);
        card?.classList.add('is-focus');
        card?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        announce(`请先解锁${result.item.name}`);
        return;
      }
      wardrobeState = result.wardrobe;
      writeStorage(STORAGE_KEYS.wardrobe, wardrobeState);
      renderWardrobe();
      window.dispatchEvent(new CustomEvent('poseverse:wardrobe-changed', { detail: { outfit: result.item } }));
      announce(`已装备${result.item.name}，角色展示已同步`);
      return;
    }
    if (event.target.closest('[data-add-friend]')) { announce('好友邀请链接已生成'); return; }
    const friend = event.target.closest('[data-friend-action]');
    if (friend) { announce(`已向${friend.dataset.friendAction}发送训练邀请`); return; }

    const claim = event.target.closest('[data-claim-achievement]');
    if (claim && !claim.disabled) {
      claim.disabled = true;
      claim.textContent = '已领取';
      announce(`已领取“${claim.dataset.claimAchievement}”奖励`);
      return;
    }

    const segment = event.target.closest('.pv-segments button, .pv-theme-options button');
    if (segment) {
      const group = segment.parentElement;
      group.querySelectorAll('button').forEach((button) => {
        const active = button === segment;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
      });
      if (group.dataset.setting === 'theme') {
        const theme = applyDashboardTheme(root, segment.dataset.settingValue || segment.textContent);
        announce(`已预览${DASHBOARD_THEMES[theme].label}主题`);
      }
      return;
    }
    const settingsAction = event.target.closest('[data-settings-action]');
    if (settingsAction) {
      const messages = {
        export: '训练数据导出任务已准备完成',
        clear: '请在确认窗口中再次确认后清除本机记录',
        licenses: '已加载 Three.js、MediaPipe、siMLPe 与开源素材许可信息',
        updates: '当前已是最新版本 1.0.0',
      };
      announce(messages[settingsAction.dataset.settingsAction] || '操作已完成');
      return;
    }
    if (event.target.closest('[data-save-settings]')) {
      const settings = { ...DEFAULT_DASHBOARD_SETTINGS };
      root.querySelectorAll('[data-setting]').forEach((group) => {
        const active = group.querySelector('.active');
        settings[group.dataset.setting] = active?.dataset.settingValue || active?.textContent.trim() || settings[group.dataset.setting];
      });
      settings.theme = normalizeDashboardTheme(settings.theme);
      root.querySelectorAll('[data-setting-toggle]').forEach((input) => {
        settings[input.dataset.settingToggle] = input.checked;
      });
      root.querySelectorAll('[data-setting-input]').forEach((input) => {
        settings[input.dataset.settingInput] = input.value;
      });
      applyDashboardTheme(root, settings.theme);
      root.classList.toggle('pv-high-contrast', settings.contrast === true);
      try {
        const displayResult = await applyDisplayModePreferences({
          windowMode: settings.windowMode,
          aspectRatio: settings.aspectRatio,
          uiScale: settings.uiScale,
        }, {
          bridge: window.poseVerseDisplay,
          documentRef: document,
        });
        writeStorage(STORAGE_KEYS.settings, settings);
        announce(displayResult.isFullScreen
          ? '设置已保存，已进入真正全屏；按 Esc 可退出'
          : '设置已保存，窗口版式已锁定');
      } catch (error) {
        announce(error?.message || '显示设置保存失败，请重试');
      }
      return;
    }
    if (event.target.closest('[data-dashboard-action="logout"]')) showLogin();
  });

  const bindKeyboardActivation = (element, action) => {
    if (!element) return;
    element.addEventListener('click', action);
    element.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      action();
    });
  };

  bindKeyboardActivation(root.querySelector('.dashboard-top-user'), () => showPage('profile'));
  bindKeyboardActivation(root.querySelector('.dashboard-player-mini'), () => showPage('profile'));
  login.querySelector('[data-demo-login]')?.addEventListener('click', () => hideLogin('游客玩家'));
  login.querySelector('form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const account = new FormData(event.currentTarget).get('account');
    hideLogin(String(account || '元境玩家'));
  });

  const savedSettings = readStorage(STORAGE_KEYS.settings, DEFAULT_DASHBOARD_SETTINGS);
  root.querySelectorAll('[data-setting]').forEach((group) => {
    const value = group.dataset.setting === 'theme'
      ? normalizeDashboardTheme(savedSettings[group.dataset.setting])
      : savedSettings[group.dataset.setting];
    group.querySelectorAll('button').forEach((button) => {
      const buttonValue = button.dataset.settingValue || button.textContent.trim();
      const active = buttonValue === value;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  });
  root.querySelectorAll('[data-setting-toggle]').forEach((input) => {
    if (Object.hasOwn(savedSettings, input.dataset.settingToggle)) input.checked = Boolean(savedSettings[input.dataset.settingToggle]);
  });
  root.querySelectorAll('[data-setting-input]').forEach((input) => {
    const value = savedSettings[input.dataset.settingInput];
    if (typeof value === 'string') input.value = value;
  });
  applyDashboardTheme(root, savedSettings.theme);
  root.classList.toggle('pv-high-contrast', savedSettings.contrast === true);
  updateCurrency();
  renderStore();
  renderWardrobe();
  const initial = location.hash.slice(1);
  if (initial === 'login') showLogin();
  else showPage(PAGE_IDS.has(initial) ? initial : 'overview', { history: false });
  window.__poseverseDashboardPages = {
    showPage,
    showLogin,
    get currentView() { return currentView; },
    get commerce() { return { ...commerceState, owned: [...commerceState.owned] }; },
    get wardrobe() { return { ...wardrobeState }; },
  };
}
