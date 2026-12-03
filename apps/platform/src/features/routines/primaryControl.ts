import type { CourseState } from '../course/CourseController'

export interface RoutinePrimaryControl {
  action: 'camera' | 'start' | 'pause' | 'resume' | 'none'
  label: string
  shortLabel: string
  hint: string
  disabled: boolean
  pending?: boolean
}

interface Input {
  cameraMode: 'idle' | 'error' | 'requesting_permission' | 'model_loading' | 'live' | 'demo'
  courseState: CourseState
  sessionStatus: 'ready' | 'active' | 'paused' | 'completed'
  stageStatus: 'loading' | 'ready' | 'error'
  framingValid: boolean
  poseUnavailable: boolean
  countdown: number
}

/** The primary button follows the course phase, not just whether the camera loop is running. */
export function routinePrimaryControl(input: Input): RoutinePrimaryControl {
  const blocked = (label: string, shortLabel: string, hint: string, pending = false): RoutinePrimaryControl =>
    ({ action: 'none', disabled: true, label, shortLabel, hint, pending })
  if (input.sessionStatus === 'completed' || ['TRANSITION', 'COURSE_COMPLETE', 'COURSE_INCOMPLETE'].includes(input.courseState)) {
    return blocked('训练已结束', '已结束', '本次训练已结束，可查看报告或返回课程。')
  }
  if (input.cameraMode === 'requesting_permission') return blocked('等待摄像头授权', '等待授权', '请在浏览器中允许使用摄像头。', true)
  if (input.cameraMode === 'model_loading') return blocked('正在加载识别模型', '加载中', '摄像头已连接，正在准备人体识别。', true)
  if (input.cameraMode === 'idle' || input.cameraMode === 'error') return {
    action: 'camera', disabled: false,
    label: input.cameraMode === 'error' ? '重试摄像头' : '开始训练',
    shortLabel: input.cameraMode === 'error' ? '重试' : '开始',
    hint: '点击开启摄像头，全身入镜后可点击开始或双手合拢开始。',
  }
  if (input.sessionStatus === 'paused') return { action: 'resume', label: '继续训练', shortLabel: '继续', disabled: false, hint: '继续本次训练；识别不到人体时等待回到画面。' }
  if (input.courseState === 'PAUSED') return blocked('等待回到画面', '等待入镜', '已自动暂停，请回到画面中；识别到后继续。')
  if (input.courseState === 'ACTIVE') return { action: 'pause', label: '暂停训练', shortLabel: '暂停', disabled: false, hint: '暂停示范和本次训练，保留进度。' }
  if (input.stageStatus === 'loading') return blocked('正在加载示范', '加载中', '等待示范视频准备完成。', true)
  if (input.stageStatus === 'error') return blocked('示范视频未就绪', '未就绪', '请先重新加载左侧示范视频。')
  if (input.courseState === 'COUNTDOWN') return blocked(`准备开始 ${input.countdown} 秒`, '准备', '倒计时后开始，请保持全身入镜。', true)
  if (!input.framingValid || input.poseUnavailable) return blocked('请全身入镜后开始', '等待入镜', '站到距屏幕约 2.5 米处，让全身和双脚完整入镜。')
  return { action: 'start', label: '开始训练', shortLabel: '开始', disabled: false, hint: '点击开始，或双手在胸前合拢并保持。' }
}
