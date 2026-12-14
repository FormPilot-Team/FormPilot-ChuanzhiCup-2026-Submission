export const POSE_INPUT_ERROR_CODES = Object.freeze({
  CAMERA_PERMISSION_DENIED: 'camera_permission_denied',
  CAMERA_NOT_FOUND: 'camera_not_found',
  CAMERA_IN_USE: 'camera_in_use',
  CAMERA_DISCONNECTED: 'camera_disconnected',
  VIDEO_UNREADABLE: 'video_unreadable',
  HAND_MODEL_INIT_FAILED: 'hand_model_init_failed',
  MODEL_INIT_FAILED: 'model_init_failed',
  INFERENCE_FAILED: 'inference_failed',
  UNKNOWN: 'unknown',
});

const DEFINITIONS = Object.freeze({
  [POSE_INPUT_ERROR_CODES.CAMERA_PERMISSION_DENIED]: '未获得摄像头权限，请在浏览器或系统设置中允许访问后重试。',
  [POSE_INPUT_ERROR_CODES.CAMERA_NOT_FOUND]: '未找到可用摄像头，请检查设备连接后重新选择摄像头。',
  [POSE_INPUT_ERROR_CODES.CAMERA_IN_USE]: '摄像头正在被其他应用占用，请关闭占用程序后重试。',
  [POSE_INPUT_ERROR_CODES.CAMERA_DISCONNECTED]: '摄像头连接中断，请重新连接设备并重启动作识别。',
  [POSE_INPUT_ERROR_CODES.VIDEO_UNREADABLE]: '输入视频无法读取，请重新选择受支持且未损坏的视频文件。',
  [POSE_INPUT_ERROR_CODES.HAND_MODEL_INIT_FAILED]: '手势模型初始化失败，已自动重试；请点击“启用摄像头并开始测试”再次尝试。',
  [POSE_INPUT_ERROR_CODES.MODEL_INIT_FAILED]: '姿态模型初始化失败，请检查资源连接后重启动作识别。',
  [POSE_INPUT_ERROR_CODES.INFERENCE_FAILED]: '姿态识别运行中断，请重启动作识别。',
  [POSE_INPUT_ERROR_CODES.UNKNOWN]: '动作识别暂时不可用，请重试。',
});

export class PoseInputError extends Error {
  constructor(code, cause = null) {
    super(DEFINITIONS[code] || DEFINITIONS[POSE_INPUT_ERROR_CODES.UNKNOWN], cause ? { cause } : undefined);
    this.name = 'PoseInputError';
    this.code = code;
    this.recoverable = code !== POSE_INPUT_ERROR_CODES.MODEL_INIT_FAILED;
  }

  toJSON() {
    return { code: this.code, message: this.message, recoverable: this.recoverable };
  }
}

export function classifyPoseInputError(error, context = 'camera') {
  if (error instanceof PoseInputError) return error;
  if (context === 'video') return new PoseInputError(POSE_INPUT_ERROR_CODES.VIDEO_UNREADABLE, error);
  if (context === 'hand-model') return new PoseInputError(POSE_INPUT_ERROR_CODES.HAND_MODEL_INIT_FAILED, error);
  if (context === 'model') return new PoseInputError(POSE_INPUT_ERROR_CODES.MODEL_INIT_FAILED, error);
  if (context === 'inference') return new PoseInputError(POSE_INPUT_ERROR_CODES.INFERENCE_FAILED, error);
  if (context === 'disconnect') return new PoseInputError(POSE_INPUT_ERROR_CODES.CAMERA_DISCONNECTED, error);
  const name = String(error?.name || '');
  const message = String(error?.message || '').toLowerCase();
  if (['NotAllowedError', 'PermissionDeniedError', 'SecurityError'].includes(name)
    || /permission|denied|not allowed/.test(message)) {
    return new PoseInputError(POSE_INPUT_ERROR_CODES.CAMERA_PERMISSION_DENIED, error);
  }
  if (['NotFoundError', 'DevicesNotFoundError', 'OverconstrainedError'].includes(name)
    || /not found|no device|device not found/.test(message)) {
    return new PoseInputError(POSE_INPUT_ERROR_CODES.CAMERA_NOT_FOUND, error);
  }
  if (['NotReadableError', 'TrackStartError'].includes(name)
    || /in use|busy|could not start video source|track start/.test(message)) {
    return new PoseInputError(POSE_INPUT_ERROR_CODES.CAMERA_IN_USE, error);
  }
  if (['AbortError'].includes(name) || /disconnect|ended/.test(message)) {
    return new PoseInputError(POSE_INPUT_ERROR_CODES.CAMERA_DISCONNECTED, error);
  }
  return new PoseInputError(POSE_INPUT_ERROR_CODES.UNKNOWN, error);
}
