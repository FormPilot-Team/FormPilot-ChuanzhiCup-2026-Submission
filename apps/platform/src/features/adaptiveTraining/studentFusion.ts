import type { StudentFusionMode } from './teacherStudent.ts'

/** 蒸馏第二轮选定的参与方式与权重：开发集（种子 0–299）上 25 个保留情境全部不变、成本最低的候选。由 scripts/adaptive-training/distill/select-r2.mjs 生成。 */
export const STUDENT_FUSION: { mode: StudentFusionMode; weight: number } = { mode: 'split', weight: 1 }
