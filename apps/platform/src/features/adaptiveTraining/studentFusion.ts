import type { StudentFusionMode } from './teacherStudent.ts'

/** 蒸馏第二轮选定的参与方式与权重。尚未在开发集上选择：权重 0 = 不用学生。由 scripts/adaptive-training/distill/select-r2.mjs 生成。 */
export const STUDENT_FUSION: { mode: StudentFusionMode; weight: number } = { mode: 'split', weight: 0 }
