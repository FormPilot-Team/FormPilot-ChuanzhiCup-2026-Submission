import type { InterventionStrategy } from '../../../src/features/adaptiveTraining/protocol.ts'
import type { LocalEngineOptions } from '../../../src/features/adaptiveTraining/LocalAdaptiveDecisionEngine.ts'
import type { PersonalEvidence } from '../../../src/features/adaptiveTraining/userStateModel.ts'
import type { PersonalProfile } from '../../../src/features/adaptiveTraining/personalProfile.ts'

export type Need = 'FINE' | 'TRANSIENT' | 'CUE' | 'SKILL' | 'FATIGUE'
export const NEEDS: Need[]
export const RIGHT_ACTION: Record<Need, InterventionStrategy>
export interface SimVariant {
  name: string
  seconds: number
  mix: { TRANSIENT: number; CUE: number; SKILL: number; FATIGUE: number }
  [key: string]: unknown
}
export const NOMINAL: SimVariant
export const VARIANTS: Record<'nominal' | 'noisy' | 'slow' | 'mix', SimVariant>
export interface SimEpisode { need: Need; start: number; end: number | null; firstRight: number | null; firstRest: number | null; interventions: InterventionStrategy[] }
export interface PressModel {
  name: string; share: number; after: number
  confused: number; confusedRight: number; confusedOther: number; confusedFine: number
  tired: number; tiredAfter: number; tiredFalse: number; refractory: number
}
export const PRESS_NOMINAL: PressModel
export const PRESS_VARIANTS: Record<'nominal' | 'none' | 'everyone' | 'noisy' | 'late', PressModel>
export interface SimSession {
  seed: number
  exerciseId: string
  cost: number
  issueSeconds: number
  wrongInterventions: number
  wrongByNeed: Record<Need, number>
  wrongPauses: number
  pauses: number
  userPauses: number
  presses: { confused: number; tired: number }
  episodes: SimEpisode[]
  calibration: Array<[number, 0 | 1, Need, InterventionStrategy]>
  timeline: string
  personalEvidence: PersonalEvidence | null
}
export function personalMix(userSeed: number, variant?: SimVariant, spread?: number): SimVariant['mix']
export interface SimUser { userSeed: number; mix: SimVariant['mix']; fatigueAfter: number; profile: PersonalProfile | null; presser: boolean; sessions: SimSession[] }
export function personalFatigueStart(userSeed: number, variant?: SimVariant, fatigueSpread?: number): number
export function simulateUser(userSeed: number, variant?: SimVariant, options?: { sessions?: number; spread?: number; policy?: 'v2' | 'personal' | 'oracle'; strength?: number; feedback?: LocalEngineOptions['feedback']; press?: PressModel; fatigueSpread?: number; timing?: { strength: number; guard: boolean } }): SimUser
export function simulateSession(seed: number, variant?: SimVariant, engineOptions?: LocalEngineOptions, onSecond?: (info: { t: number; need: Need; paused: boolean; decision: unknown; engine: unknown; exerciseId: string; code: string | undefined }) => void, press?: PressModel): SimSession
export function ece(pairs: Array<[number, number, ...unknown[]]>, bins?: number): number | null
export function reliabilityTable(pairs: Array<[number, number, ...unknown[]]>, bins?: number): Array<{ bin: string; n: number; meanProbability: number | null; hitRate: number | null }>
export function pairedCi(a: number[], b: number[], resamples?: number, seed?: number): { mean: number; lo: number; hi: number }
export function summarize(sessions: SimSession[]): Record<string, unknown>
