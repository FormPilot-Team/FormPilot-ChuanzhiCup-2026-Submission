export const PREFLIGHT_MODEL_SOURCES = Object.freeze([
  '本地规则',
  'Qwen/Qwen3.5-9B',
]);

export function sanitizePreflightCustomStatus(value, max = 240) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

export function deriveCustomStatusSafety(value) {
  const text = sanitizePreflightCustomStatus(value)
    .replace(/(?:没有|无|未感到|并不|不)(?:明显)?(?:疼痛|头晕|眩晕|胸痛|呼吸困难|受伤)/g, '');
  const hardStop = /胸痛|呼吸困难|剧痛|明显头晕|眩晕|恶心|受伤|疼得厉害/.test(text);
  const cautious = hardStop || /疼|痛|疲惫|乏力|不舒服|膝|腰|肩|颈|腿/.test(text);
  return Object.freeze({
    hardStop,
    cautious,
    note: hardStop
      ? '自述包含明显不适，本地规则建议停止挑战并休息。'
      : cautious ? '自述包含疲劳或局部不适，本次建议降低强度与动作幅度。' : '',
  });
}

export const CONTROL_MODES = Object.freeze({
  gesture: { key: 'gesture', label: '手势', camera: '单手入镜', icon: 'hand' },
  'full-body': { key: 'full-body', label: '全身', camera: '全身入镜', icon: 'scan-line' },
  'upper-body': { key: 'upper-body', label: '上半身', camera: '头肩清晰 · 双手动作时手腕入镜', icon: 'accessibility' },
  keyboard: { key: 'keyboard', label: '键盘', camera: '无需摄像头', icon: 'keyboard' },
});

const action = (id, title, detail, cue = '') => Object.freeze({
  id,
  demoId: id,
  testId: id,
  title,
  detail,
  cue,
});

export const GAME_PROFILES = Object.freeze([
  Object.freeze({
    id: 'city-racing', name: globalThis.island?.launch?.gameId === 'racing' ? '海边赛车道' : '城市赛车', code: 'CITY / RACE', engineTheme: 'city',
    aliases: ['城市赛车', '赛车', '竞技专区'], controls: ['gesture', 'full-body', 'upper-body', 'keyboard'],
    mission: '在城市夜赛中用身体或手势控制速度、转向与冲刺。', cta: '进入城市赛道',
    advice: '先用小幅输入确认转向响应，第一圈保持稳定节奏。',
    actions: {
      gesture: [
        action('palm-open', '张手加速', '五指自然展开，手掌完整留在画面内。', '手掌状态：五指张开'),
        action('palm-steer', '左右移动换道', '先稳定张手约 0.2 秒自动定中；基础模式中，手在左侧进入左车道，手在中间进入中间车道，手在右侧进入右车道。', '将手掌依次移动到左侧、中间和右侧'),
        action('palm-fist', '握拳刹车', '完整握拳并短暂停留，车辆立即减速。', '手掌状态：完整握拳'),
      ],
      'full-body': [
        action('march', '原地踏步加速', '左右膝交替抬起，保持躯干直立。'),
        action('torso-lean', '躯干倾斜转向', '肩线相对髋部向左或向右倾斜，回正后再换方向。'),
        action('hands-up', '双手抬起冲刺', '双手舒适抬过肩线，短暂保持后放下。'),
      ],
      'upper-body': [
        action('upper-shift', '肩线横移转向', '保持肩膀水平，上身整体向左或向右平移。'),
        action('hands-up', '双手抬起冲刺', '双手缓慢抬过肩线，不要耸肩。'),
        action('neutral-center', '肩线回中巡航', '肩膀回到画面中央并稳定保持，车辆恢复直行。'),
      ],
      keyboard: [
        action('keyboard-throttle', 'W / ↑ 加速', '持续按住前进键建立车速。'),
        action('keyboard-steer', 'A / D 转向', '连续控制方向，松开后平滑回正。'),
        action('keyboard-brake', 'S / ↓ 刹车', '提前制动；空格可触发能量冲刺。'),
      ],
    },
  }),
  Object.freeze({
    id: 'fantasy-run', name: '奇幻闯关', code: 'RELIC / RUN', engineTheme: 'fantasy',
    aliases: ['奇幻闯关', '遗迹奔逃', '肩颈舒展', '唤醒训练'], controls: ['full-body', 'upper-body', 'keyboard'],
    mission: '沿遗迹路线换道、越障并保持平衡，摆脱石像守卫。', cta: '开始遗迹奔逃',
    advice: '先确认中线位置，再用清晰而克制的动作通过首组机关。',
    actions: {
      'full-body': [
        action('torso-lean', '躯干倾斜换道', '肩线相对髋部向目标路线倾斜，不需要跨步。'),
        action('hands-up', '双手上举越障', '双手同时抬过肩线，触发越障。'),
        action('crouch', '降低重心滑行', '屈膝降低肩部高度，保持膝盖朝向脚尖。'),
        action('neutral-center', '回中稳定', '肩髋回到画面中线并稳定保持。'),
      ],
      'upper-body': [
        action('upper-shift', '肩线横移换道', '保持肩膀水平，将头肩整体向目标路线平移。'),
        action('hands-up', '双手上举越障', '双手同时抬过肩线，触发越障。'),
        action('arms-cross', '双臂交叉滑行', '双臂在胸前交叉成 X，短暂保持即可触发滑行动画。'),
        action('neutral-center', '回中平衡', '肩膀回到画面中央并稳定保持。'),
      ],
      keyboard: [
        action('keyboard-steer', 'A / D 换道', '切换到相邻遗迹路线。'),
        action('keyboard-jump', 'W / Space 跳跃', '越过低矮障碍。'),
        action('keyboard-brake', 'S / ↓ 滑行', '穿过横梁；R 可回到中线。'),
      ],
    },
  }),
  Object.freeze({
    id: 'ninja-duel', name: '忍者对决', code: 'NINJA / DUEL', engineTheme: 'ninja',
    aliases: ['忍者对决', '力量强化'], controls: ['full-body', 'upper-body'],
    mission: '跟随道场提示完成举手、展臂、侧伸与躯干闪避。', cta: '进入忍者道场',
    advice: '先建立护架，再观察攻击方向；动作清晰比幅度更重要。',
    actions: {
      'full-body': [
        action('hands-up', '双手举起格挡', '双手同时举过肩线，形成上方防护。'),
        action('arms-open', '双臂展开防护', '双臂向身体两侧打开，手腕保持在髋部以上。'),
        action('reach-side', '向提示侧上方伸手', '一侧手臂清晰伸向左上或右上目标。'),
        action('torso-lean', '躯干侧倾闪避', '肩线相对髋部向提示侧倾斜并及时回中。'),
      ],
      'upper-body': [
        action('hands-up', '双手举起格挡', '双手同时举过肩线，形成上方防护。'),
        action('arms-open', '双臂展开防护', '双臂向身体两侧打开，手腕保持在髋部以上。'),
        action('reach-side', '向提示侧上方伸手', '一侧手臂清晰伸向左上或右上目标。'),
        action('torso-lean', '上身侧倾闪避', '肩线相对髋部向提示侧倾斜并及时回中。'),
      ],
    },
  }),
  Object.freeze({
    id: 'football', name: '竞技足球', code: 'ARENA / FOOTBALL', engineTheme: 'ninja',
    aliases: ['竞技足球', '竞技专区'], controls: ['full-body'],
    mission: '通过举手、展臂、侧伸和躯干闪避完成当前竞技场目标。', cta: '开始足球挑战',
    advice: '当前版本使用上肢竞技动作，先看目标提示，再完成清晰侧伸。',
    actions: { 'full-body': [
      action('hands-up', '双手举起防守', '双手同时举过肩线，完成上方防守。'),
      action('arms-open', '双臂展开拦截', '双臂向两侧展开，覆盖横向目标。'),
      action('reach-side', '向提示侧伸手触球', '一侧手臂伸向左上或右上目标。'),
      action('torso-lean', '躯干侧倾闪避', '肩线相对髋部向提示侧倾斜并回中。'),
    ] },
  }),
  Object.freeze({
    id: 'boxing', name: '拳击对战', code: 'ARENA / BOXING', engineTheme: 'ninja', launchKind: 'boxing',
    aliases: ['拳击对战', '节奏拳击'], controls: ['full-body', 'upper-body'],
    mission: '用护架、直拳和闪避完成节奏回合，保持安全出拳范围。', cta: '开始拳击回合',
    advice: '先用轻拳建立节奏，出拳后立即收回护架。',
    actions: {
      'full-body': [
        action('guard', '保持护架', '双拳回到面部两侧，肘部自然下沉。'),
        action('punch', '交替直拳', '左右拳向前伸出，出拳后立即收回，肘部不要锁死。'),
        action('dodge', '躯干侧倾闪避', '头肩向提示侧倾斜并及时回中，脚下保持稳定。'),
      ],
      'upper-body': [
        action('guard', '保持护架', '双拳回到面部两侧，肘部自然下沉。'),
        action('punch', '交替直拳', '左右拳向前伸出，出拳后立即收回，肘部不要锁死。'),
        action('dodge', '上身侧倾闪避', '头肩向提示侧倾斜并及时回中，保持坐姿稳定。'),
      ],
    },
  }),
  Object.freeze({
    id: 'holo-archery', name: '光弦竞技场', code: 'SKY / ARCHERY', engineTheme: 'fantasy', launchKind: 'holo-archery',
    aliases: ['光弦竞技场', '光弦射箭', '射箭'], controls: ['upper-body', 'full-body', 'keyboard'],
    mission: '在高空靶场完成瞄准、拉弓与放箭，结合风向修正稳定命中。', cta: '进入光弦竞技场',
    advice: '先建立舒适弓架，再逐步拉弓；肩颈保持放松，避免锁死肘部。',
    actions: {
      'upper-body': [
        action('neutral-center', '保持自然站姿', '头肩回到画面中央，放松肩颈并稳定呼吸。'),
        action('reach-side', '伸出持弓手', '一侧手臂向目标方向伸出，肘部保留自然弯曲。'),
        action('arms-open', '建立拉弓姿势', '双臂向两侧打开，模拟持弓与拉弦并短暂保持。'),
      ],
      'full-body': [
        action('neutral-center', '稳定射箭站姿', '双脚自然分开，身体回中并保持稳定。'),
        action('reach-side', '伸出持弓手', '一侧手臂向目标方向伸出，躯干保持正直。'),
        action('arms-open', '建立拉弓姿势', '双臂向两侧打开，模拟持弓与拉弦并短暂保持。'),
      ],
      keyboard: [
        action('keyboard-steer', 'WASD 瞄准', '使用 W、A、S、D 调整准心位置。'),
        action('keyboard-throttle', '按住空格拉弓', '持续按住空格积累拉弓进度。'),
        action('keyboard-brake', '松开空格放箭', '观察风向修正准心，松开空格完成射击。'),
      ],
    },
  }),
  Object.freeze({
    id: 'ring-throw', name: '星环投掷', code: 'ORBIT / THROW', engineTheme: 'fantasy',
    aliases: ['星环投掷'], controls: ['upper-body', 'full-body'],
    mission: '沿星轨用侧倾、举手和下沉动作完成当前星环路线。', cta: '开始星环投掷',
    advice: '当前版本按身体路线输入控制，动作回中后再切换方向。',
    actions: {
      'upper-body': [
        action('torso-lean', '上身侧倾选择星轨', '肩线相对髋部向目标路线倾斜。'),
        action('hands-up', '双手上举释放星环', '双手同时抬过肩线，触发越障与释放。'),
        action('crouch', '上身下沉避开障碍', '降低肩部高度并保持头部朝向镜头。'),
      ],
      'full-body': [
        action('torso-lean', '躯干侧倾选择星轨', '肩线相对髋部向目标路线倾斜。'),
        action('hands-up', '双手上举释放星环', '双手同时抬过肩线，触发越障与释放。'),
        action('crouch', '降低重心避开障碍', '屈膝降低肩部高度，保持膝盖朝向脚尖。'),
      ],
    },
  }),
  Object.freeze({
    id: 'rhythm', name: '节奏体感', code: 'BEAT / MOTION', engineTheme: 'city',
    aliases: ['节奏体感', '有氧节拍'], controls: ['full-body'],
    mission: '跟随发光节拍完成踏步、躯干倾斜与双手举起。', cta: '开始节奏挑战',
    advice: '先找准节拍再增加动作幅度，落脚保持轻稳。',
    actions: { 'full-body': [
      action('march', '原地交替踏步', '左右膝交替抬起，让步频跟随屏幕节拍。'),
      action('torso-lean', '躯干左右倾斜', '肩线相对髋部向节拍提示侧倾斜。'),
      action('hands-up', '双手举起强化节拍', '双手同时抬过肩线并稳定保持一拍。'),
    ] },
  }),
  Object.freeze({
    id: 'follow-along', name: '跟练挑战', code: 'COACH / MIRROR', engineTheme: 'fantasy',
    aliases: ['跟练挑战', '柔和拉伸', '平衡训练', '今日训练'], controls: ['full-body', 'upper-body'],
    mission: '镜像虚拟教练的伸展与平衡动作，保持自然呼吸。', cta: '开始跟练',
    advice: '以舒适范围完成镜像动作，不需要追求最大幅度。',
    actions: {
      'full-body': [
        action('torso-lean', '镜像躯干侧倾', '肩线相对髋部跟随屏幕方向缓慢倾斜。'),
        action('hands-up', '双手上举伸展', '双手同时举过肩线，在舒适范围内伸展。'),
        action('crouch', '降低重心下沉', '屈膝降低肩部高度，保持膝盖朝向脚尖。'),
        action('neutral-center', '回中平衡保持', '肩髋回到画面中线，稳定呼吸与重心。'),
      ],
      'upper-body': [
        action('torso-lean', '镜像上身侧倾', '肩线相对髋部跟随屏幕方向缓慢倾斜。'),
        action('hands-up', '双手上举伸展', '双手同时举过肩线，在舒适范围内伸展。'),
        action('crouch', '上身缓慢下沉', '降低肩部高度并保持头部朝向镜头。'),
        action('neutral-center', '肩线回中平衡', '肩膀回到画面中央并稳定呼吸。'),
      ],
    },
  }),
]);

export function getGameProfile(value) {
  const normalized = String(value || '').trim().toLowerCase();
  return GAME_PROFILES.find((profile) => (
    profile.id.toLowerCase() === normalized
    || profile.name.toLowerCase() === normalized
    || profile.aliases.some((alias) => alias.toLowerCase() === normalized)
  )) || GAME_PROFILES[0];
}

export function getControlProfile(key) {
  return CONTROL_MODES[key] || CONTROL_MODES['upper-body'];
}

export function getGameActions(profileOrId, controlMode) {
  const profile = typeof profileOrId === 'string' ? getGameProfile(profileOrId) : profileOrId;
  const legalControl = profile.controls.includes(controlMode) ? controlMode : profile.controls[0];
  return profile.actions[legalControl] || [];
}

export function getAgentDisplayName(status = {}) {
  const model = String(status.model || '').trim();
  return status.configured === true && model ? model : '本地安全规则';
}

export function getAgentAdvice(profileOrId, controlMode, sourceLabel) {
  const profile = typeof profileOrId === 'string' ? getGameProfile(profileOrId) : profileOrId;
  const control = getControlProfile(controlMode);
  if (!sourceLabel || sourceLabel === '本地安全规则' || sourceLabel === '本地规则') {
    return `本地安全规则已按${control.label}控制检查${profile.name}的取景、空间与动作范围。`;
  }
  return `${sourceLabel} 建议：${profile.advice} 建议仅作参考，不会改变本地安全判定。`;
}

export function getPreflightMatrixStats(modelCount = PREFLIGHT_MODEL_SOURCES.length) {
  const legalControls = GAME_PROFILES.reduce((total, profile) => total + profile.controls.length, 0);
  return Object.freeze({
    games: GAME_PROFILES.length,
    models: modelCount,
    legalControls,
    combinations: legalControls * modelCount,
  });
}
