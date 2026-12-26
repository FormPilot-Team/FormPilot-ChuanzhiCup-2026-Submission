export function cameraGuide(mode, inputMode, stepGuide) {
  if (mode === 'handmove')
    return '取景要求：双手手掌、手指和手腕完整入镜<br><small>稳定识别3秒后热身 · 移动手掌触碰左右音块 · 无需识别双脚</small>';
  if (inputMode === 'hand' || mode === 'handdance')
    return '取景要求：双手手掌、手指和手腕完整入镜<br><small>稳定识别3秒后热身 · 握拳等待，达线后张开对应手掌 · 无需识别双脚</small>';
  return stepGuide;
}
