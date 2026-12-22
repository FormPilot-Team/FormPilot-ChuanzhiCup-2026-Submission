import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { COACH_FLOW_LIMITS, COACH_FLOW_PROTOCOL, parseFlowRequest, type CoachFlowEvent, type CoachFlowHealth } from '../../src/features/coachLlm/flow/protocol'
import type { CoachServiceConfig } from './config'
import { runCoachFlow } from './flow'
import type { FlowModel } from './models'

/**
 * The coach service: GET /v1/coach/flow/health and POST /v1/coach/flow/turn (newline-delimited JSON events).
 * Loopback bind, exact Origin and Host check, bounded body, one turn at a time, per-minute and per-day limits. It keeps
 * no conversation and logs only outcome and duration, never a question, an answer or a key.
 */
function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let bytes = 0
    req.on('data', (chunk: Buffer) => {
      bytes += chunk.length
      if (bytes > COACH_FLOW_LIMITS.bodyBytes) { req.destroy(); reject(new Error('TOO_LARGE')); return }
      chunks.push(chunk)
    })
    req.once('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.once('error', reject)
  })
}

/** Ollama drops an idle model after 30 minutes (`keep_alive`), and loading it again can take a minute. */
const LOADED_MS = 25 * 60_000

export function createCoachService(config: CoachServiceConfig, options: { now?: () => number; log?: (line: string) => void; /** Load the local model before the first question. */ warm?: boolean } = {}) {
  const now = options.now ?? (() => Date.now())
  const log = options.log ?? ((line: string) => console.log(`[coach] ${line}`))
  const minute: number[] = []
  const day: number[] = []
  let active = false

  const json = (res: ServerResponse, status: number, body: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(body)) }
  const usable = async (): Promise<FlowModel[]> => {
    const ready = await Promise.all(config.models.map((model) => model.ready(AbortSignal.timeout(1500))))
    return config.models.filter((_, index) => ready[index])
  }

  /** Loads the local model when the service starts and when a page opens, so no question has to wait for it. */
  let loadedUntil = 0
  const warm = async (models: readonly FlowModel[]): Promise<void> => {
    const [first] = models
    if (!options.warm || first?.info.location !== 'local' || active || now() < loadedUntil) return
    loadedUntil = now() + LOADED_MS
    const at = now()
    try {
      await first.complete([{ role: 'user', content: '你好' }], { maxTokens: 1, signal: AbortSignal.timeout(180_000) })
      log(`本机模型已载入，用时 ${Math.round((now() - at) / 1000)} 秒`)
    } catch { loadedUntil = 0; log('本机模型没有载入成功，第一次提问会慢一些') }
  }

  const server = createServer({ maxHeaderSize: 8192 }, (req, res) => {
    const origin = req.headers.origin
    const port = (server.address() as { port: number } | null)?.port ?? config.port
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host ?? '')) { json(res, 421, { error: 'BAD_REQUEST' }); return }
    if (typeof origin !== 'string' || !config.origins.includes(origin)) { json(res, 403, { error: 'BAD_REQUEST' }); return }
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '600' }).end(); return }
    const path = (req.url ?? '/').split('?')[0]
    if (path === '/v1/coach/flow/health' && req.method === 'GET') {
      void usable().then((models) => { void warm(models); json(res, 200, { protocol: COACH_FLOW_PROTOCOL, status: models.length ? 'ready' : 'no_model', models: models.map((model) => model.info) } satisfies CoachFlowHealth) })
      return
    }
    if (path !== '/v1/coach/flow/turn' || req.method !== 'POST') { json(res, 404, { error: 'BAD_REQUEST' }); return }
    if (!/^application\/json\b/iu.test(req.headers['content-type'] ?? '')) { json(res, 415, { error: 'BAD_REQUEST' }); return }
    const at = now()
    while (minute.length && at - minute[0] > 60_000) minute.shift()
    while (day.length && at - day[0] > 86_400_000) day.shift()
    if (minute.length >= config.perMinute || day.length >= config.perDay) { json(res, 429, { error: 'RATE_LIMITED' }); return }
    if (active) { json(res, 429, { error: 'BUSY' }); return }
    active = true
    const abort = new AbortController()
    res.once('close', () => { if (!res.writableEnded) abort.abort() })
    void (async () => {
      let request = null
      try { request = parseFlowRequest(JSON.parse(await readBody(req))) } catch { /* refused below */ }
      if (!request) { json(res, 400, { error: 'BAD_REQUEST' }); return }
      minute.push(at)
      day.push(at)
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8' })
      const emit = (event: CoachFlowEvent) => { if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(event)}\n`) }
      try {
        const result = await runCoachFlow(request, { models: await usable(), onEvent: emit, signal: abort.signal })
        emit({ type: 'final', result })
        if (result.model?.location === 'local') loadedUntil = now() + LOADED_MS
        log(`${result.source}${result.fallbackReason ? ` ${result.fallbackReason}` : ''} ${result.branch ?? '-'} ${result.elapsedMs} ms`)
      } catch { emit({ type: 'error', code: abort.signal.aborted ? 'CANCELLED' : 'SERVICE_UNAVAILABLE' }) }
      res.end()
    })().catch(() => { if (!res.headersSent) json(res, 400, { error: 'BAD_REQUEST' }); else res.end() }).finally(() => { active = false })
  })
  return { server, usable, warm }
}
