import { cloudModel, localModel, type CloudModelConfig, type FlowModel } from './models'

/**
 * Coach service configuration (server side only; nothing here reaches the page).
 *
 *   COACH_MODEL_ORDER    which models to use, in order: "local" (default), "cloud,local" or "cloud"
 *   COACH_OLLAMA_PORT    local Ollama port, default 11434
 *   COACH_CLOUD_BASE_URL OpenAI-compatible https base URL, e.g. https://api.deepseek.com
 *   COACH_CLOUD_MODEL    model name at that service
 *   COACH_CLOUD_KEY      API key (put it in .env.coach.local, which git ignores)
 *   COACH_CLOUD_LABEL    name shown to users, default "<model>（云端）"
 *   COACH_CLOUD_NO_THINKING  "true" adds enable_thinking:false (Qwen on DashScope)
 *   COACH_PORT           default 4324, loopback only
 *   COACH_ORIGINS        comma-separated page origins allowed to call the service
 *   COACH_PER_MINUTE / COACH_PER_DAY  request limits, default 20 / 500
 */
export interface CoachServiceConfig {
  port: number
  origins: readonly string[]
  perMinute: number
  perDay: number
  models: readonly FlowModel[]
  /** Configuration problem in words, without any secret; the service still starts. */
  problem: string | null
}

const DEFAULT_ORIGINS = ['http://127.0.0.1:4173', 'http://localhost:4173', 'http://127.0.0.1:5173', 'http://localhost:5173', 'http://127.0.0.1:4175', 'http://localhost:4175']
const LOOPBACK = new Set(['127.0.0.1', 'localhost'])

function whole(value: string | undefined, fallback: number, min: number, max: number, name: string): number {
  if (!value) return fallback
  const number = Number(value)
  if (!Number.isSafeInteger(number) || number < min || number > max) throw new Error(`${name} 超出范围`)
  return number
}

function pageOrigin(value: string): string {
  const url = new URL(value)
  if (url.origin !== value || url.protocol !== 'http:' || !LOOPBACK.has(url.hostname)) throw new Error('COACH_ORIGINS 只接受本机页面地址')
  return value
}

export function cloudFromEnv(env: Record<string, string | undefined>): CloudModelConfig | string {
  const baseUrl = env.COACH_CLOUD_BASE_URL?.trim() ?? ''
  const model = env.COACH_CLOUD_MODEL?.trim() ?? ''
  const apiKey = env.COACH_CLOUD_KEY?.trim() ?? ''
  let url: URL
  try { url = new URL(baseUrl) } catch { return 'COACH_CLOUD_BASE_URL 未设置或不是网址' }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return 'COACH_CLOUD_BASE_URL 必须是不带参数的 https 地址'
  if (!/^[A-Za-z0-9._:/-]{1,96}$/u.test(model)) return 'COACH_CLOUD_MODEL 未设置或格式不对'
  if (!/^[\x21-\x7e]{8,512}$/u.test(apiKey)) return 'COACH_CLOUD_KEY 未设置或格式不对'
  const label = (env.COACH_CLOUD_LABEL?.trim() || `${model}（云端）`).slice(0, 40)
  return { baseUrl: url.href.replace(/\/+$/u, ''), model, apiKey, label, disableThinking: env.COACH_CLOUD_NO_THINKING === 'true' }
}

export function coachConfigFromEnv(env: Record<string, string | undefined>, fetcher: typeof fetch = fetch): CoachServiceConfig {
  const order = (env.COACH_MODEL_ORDER ?? 'local').split(',').map((item) => item.trim()).filter(Boolean)
  if (order.some((item) => item !== 'local' && item !== 'cloud')) throw new Error('COACH_MODEL_ORDER 只能是 local、cloud 或用逗号连接的两者')
  const models: FlowModel[] = []
  let problem: string | null = null
  for (const item of new Set(order)) {
    if (item === 'local') { models.push(localModel(whole(env.COACH_OLLAMA_PORT, 11434, 1024, 65535, 'COACH_OLLAMA_PORT'), fetcher)); continue }
    const cloud = cloudFromEnv(env)
    if (typeof cloud === 'string') problem = cloud
    else models.push(cloudModel(cloud, fetcher))
  }
  return Object.freeze({
    port: whole(env.COACH_PORT, 4324, 1024, 65535, 'COACH_PORT'),
    origins: Object.freeze(env.COACH_ORIGINS ? env.COACH_ORIGINS.split(',').map((item) => pageOrigin(item.trim())) : DEFAULT_ORIGINS),
    perMinute: whole(env.COACH_PER_MINUTE, 20, 1, 600, 'COACH_PER_MINUTE'),
    perDay: whole(env.COACH_PER_DAY, 500, 1, 100_000, 'COACH_PER_DAY'),
    models: Object.freeze(models), problem,
  })
}
