/** 典型的人被计成三类问题段的比例：校准种子（人 50000–50199，各练 8 次，共 8176 段，EM 估计），由 scripts/adaptive-training/personal/calibrate-reference.mjs 生成。 */
export const PERSONAL_COUNT_REFERENCE = { TRANSIENT: 0.3655, CUE: 0.3772, SKILL: 0.2573 } as const
/** 典型的人点“累了”时已有效训练的秒数（几何平均）：校准人 50000–50199（各练 8 次，共 231 次点击），由 scripts/adaptive-training/timing/calibrate-reference.mjs 生成。 */
export const PERSONAL_TIRED_REFERENCE_SECONDS = 173
