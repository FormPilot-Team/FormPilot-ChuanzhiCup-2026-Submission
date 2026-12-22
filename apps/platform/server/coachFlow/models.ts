import { QWEN3_4B_MODEL } from '../coachAgent/local/config.ts'
import type { FlowModelInfo } from '../../src/features/coachLlm/flow/protocol'

/** One text completion. The flow needs nothing else from a model, so any chat model can be plugged in. */
export interface FlowModel {
  info: FlowModelInfo
  /** Cheap check that the model can answer; never downloads anything. */
  ready(signal: AbortSignal): Promise<boolean>
  complete(messages: ReadonlyArray<{ role: 'system' | 'user' | 'assistant'; content: string }>, options: { maxTokens: number; signal: AbortSignal }): Promise<string>
}

export interface CloudModelConfig { baseUrl: string; model: string; apiKey: string; label: string; disableThinking: boolean }

const MAX_REPLY_BYTES = 512_000
type Json = Record<string, unknown>

async function postJson(fetcher: typeof fetch, url: string, body: unknown, headers: Record<string, string>, signal: AbortSignal): Promise<Json> {
  const response = await fetcher(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal, redirect: 'error' })
  if (!response.ok) { await response.body?.cancel(); throw new Error(`MODEL_HTTP_${response.status}`) }
  const raw = await response.text()
  if (raw.length > MAX_REPLY_BYTES) throw new Error('MODEL_REPLY_TOO_LARGE')
  return JSON.parse(raw) as Json
}

/** Qwen-style hidden reasoning never reaches the answer, even when a server ignores the off switch. */
const visible = (value: unknown): string => (typeof value === 'string' ? value.replace(/<think>[\s\S]*?(<\/think>|$)/gu, '').trim() : '')

/** The pinned local model on this computer's Ollama. */
export function localModel(port: number, fetcher: typeof fetch = fetch, model: string = QWEN3_4B_MODEL): FlowModel {
  const base = `http://127.0.0.1:${port}`
  return {
    info: { label: model === QWEN3_4B_MODEL ? 'Qwen3-4B（本机）' : `${model}（本机）`, location: 'local' },
    async ready(signal) {
      try {
        const response = await fetcher(`${base}/api/tags`, { signal })
        const body = await response.json() as { models?: Array<{ name?: string }> }
        return response.ok && !!body.models?.some((item) => item.name === model)
      } catch { return false }
    },
    async complete(messages, { maxTokens, signal }) {
      const body = await postJson(fetcher, `${base}/api/chat`, { model, messages, stream: false, think: false, keep_alive: '30m', options: { temperature: 0.3, top_p: 0.8, num_ctx: 8192, num_predict: maxTokens } }, {}, signal)
      return visible((body.message as Json | undefined)?.content)
    },
  }
}

/** Any OpenAI-compatible service. The key stays in this process: never in a response, an error or a log line. */
export function cloudModel(config: CloudModelConfig, fetcher: typeof fetch = fetch): FlowModel {
  return {
    info: { label: config.label, location: 'cloud' },
    // A cloud model is taken as ready; a failed call falls through to the next model within the same turn.
    ready: async () => true,
    async complete(messages, { maxTokens, signal }) {
      const body = await postJson(fetcher, `${config.baseUrl}/chat/completions`, { model: config.model, messages, stream: false, temperature: 0.3, top_p: 0.8, max_tokens: maxTokens, ...(config.disableThinking ? { enable_thinking: false } : {}) }, { Authorization: `Bearer ${config.apiKey}` }, signal)
      const choice = Array.isArray(body.choices) ? body.choices[0] as Json | undefined : undefined
      return visible((choice?.message as Json | undefined)?.content)
    },
  }
}
