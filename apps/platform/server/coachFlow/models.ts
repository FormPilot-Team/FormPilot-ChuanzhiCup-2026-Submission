import { QWEN3_4B_MODEL } from '../coachAgent/local/config.ts'
import type { FlowModelInfo } from '../../src/features/coachLlm/flow/protocol'

export interface ModelCall {
  maxTokens: number
  signal: AbortSignal
  /** Asks for a stream: called with everything written so far, again and again. */
  onText?: (text: string) => void
}

/** One text completion. The flow needs nothing else from a model, so any chat model can be plugged in. */
export interface FlowModel {
  info: FlowModelInfo
  /** Cheap check that the model can answer; never downloads anything. */
  ready(signal: AbortSignal): Promise<boolean>
  complete(messages: ReadonlyArray<{ role: 'system' | 'user' | 'assistant'; content: string }>, options: ModelCall): Promise<string>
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

/** Reads a streamed reply line by line (NDJSON, or server-sent events with their `data:` prefix) and joins the pieces. */
async function readStream(fetcher: typeof fetch, url: string, body: unknown, headers: Record<string, string>, call: ModelCall, piece: (row: Json) => unknown): Promise<string> {
  const response = await fetcher(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: call.signal, redirect: 'error' })
  if (!response.ok || !response.body) { await response.body?.cancel(); throw new Error(`MODEL_HTTP_${response.status}`) }
  const decoder = new TextDecoder()
  let buffer = ''
  let text = ''
  const take = (line: string) => {
    const row = line.replace(/^data:\s*/u, '').trim()
    if (!row.startsWith('{')) return
    const part = piece(JSON.parse(row) as Json)
    if (typeof part !== 'string' || !part) return
    text += part
    if (text.length > MAX_REPLY_BYTES) throw new Error('MODEL_REPLY_TOO_LARGE')
    call.onText?.(visible(text))
  }
  const reader = response.body.getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      buffer += decoder.decode(value, { stream: !done })
      const lines = buffer.split('\n')
      buffer = done ? '' : lines.pop()!
      lines.forEach(take)
      if (done) return visible(text)
    }
  } finally { void reader.cancel().catch(() => {}) }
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
    async complete(messages, call) {
      const ask = { model, messages, stream: !!call.onText, think: false, keep_alive: '30m', options: { temperature: 0.3, top_p: 0.8, num_ctx: 8192, num_predict: call.maxTokens } }
      if (call.onText) return readStream(fetcher, `${base}/api/chat`, ask, {}, call, (row) => (row.message as Json | undefined)?.content)
      const body = await postJson(fetcher, `${base}/api/chat`, ask, {}, call.signal)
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
    async complete(messages, call) {
      const url = `${config.baseUrl}/chat/completions`
      const headers = { Authorization: `Bearer ${config.apiKey}` }
      const ask = { model: config.model, messages, stream: !!call.onText, temperature: 0.3, top_p: 0.8, max_tokens: call.maxTokens, ...(config.disableThinking ? { enable_thinking: false } : {}) }
      const first = (row: Json) => (Array.isArray(row.choices) ? row.choices[0] as Json | undefined : undefined)
      if (call.onText) return readStream(fetcher, url, ask, headers, call, (row) => (first(row)?.delta as Json | undefined)?.content)
      const choice = first(await postJson(fetcher, url, ask, headers, call.signal))
      return visible((choice?.message as Json | undefined)?.content)
    },
  }
}
