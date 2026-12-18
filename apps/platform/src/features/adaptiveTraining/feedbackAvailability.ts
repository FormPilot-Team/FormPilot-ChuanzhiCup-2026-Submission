import { PRODUCT_LOCAL_ENGINE, PRODUCT_USER_FEEDBACK } from './LocalAdaptiveDecisionEngine'
import { FEEDBACK_HANDLING } from './feedbackSettings'

/** 训练页是否显示“没看懂 / 累了”按钮 */
export const USER_FEEDBACK_ENABLED: boolean = PRODUCT_USER_FEEDBACK && FEEDBACK_HANDLING !== null && PRODUCT_LOCAL_ENGINE === 'v2'

/**
 * 远距离反馈手势（举手 = 没看懂，双手叉腰站定 = 累了），与按钮同时打开，走同一个入口。
 * 只在训练页（六个热身动作）打开；套路页不开：八段锦“调理脾胃须单举”本身就是单手上举。
 * 误触发与识别检查见 docs/adaptive-training/FEEDBACK_GESTURES.md。
 */
export const FEEDBACK_GESTURES_ENABLED: boolean = USER_FEEDBACK_ENABLED
