import type { FatigueTiming } from './personalProfile'

/** 疲劳时间因人而异：开发集选定的方式。由 scripts/adaptive-training/timing/select.mjs 生成；是否上线看 PRODUCT_PERSONAL_FATIGUE。 */
export const FATIGUE_TIMING: FatigueTiming | null = {"strength":1,"guard":true}
