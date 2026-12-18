import type { FeedbackHandling } from './LocalAdaptiveDecisionEngine'

/** 一键反馈：开发集选定的处理方式与证据强度。由 scripts/adaptive-training/feedback/select.mjs 生成。 */
export const FEEDBACK_HANDLING: { handling: FeedbackHandling; strength: number } | null = {"handling":"model","strength":10}
