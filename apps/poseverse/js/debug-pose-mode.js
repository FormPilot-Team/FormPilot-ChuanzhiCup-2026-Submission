export function isPoseDebugEnabled(search = '') {
  return new URLSearchParams(String(search)).get('debugPose') === '1';
}

// factory 仅在显式调试参数下调用，保证普通模式不创建或加载验收工具。
export function whenPoseDebugEnabled(search, factory) {
  if (!isPoseDebugEnabled(search)) return null;
  return factory();
}
