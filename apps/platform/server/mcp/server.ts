import type { McpTool } from './tools'

/**
 * The Model Context Protocol over standard input and output: one JSON-RPC message per line. Only the tools part of the
 * protocol is offered. Nothing but protocol messages may be written to the output.
 */
export const MCP_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'] as const
const INSTRUCTIONS = '推荐训练前先问用户今天有没有急性疼痛、头晕或近期受伤。知识库没有的内容不要自行补充，也不要承诺疗效。'

type Json = Record<string, unknown>
type Id = string | number
export interface McpReply { jsonrpc: '2.0'; id: Id | null; result?: Json; error?: { code: number; message: string } }

const isObject = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value)

/** The part of JSON Schema that the tools use: types, choices, limits and required or unknown fields. */
export function argumentProblem(schema: Json, value: unknown, name = '参数'): string | null {
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) return `${name} 只能是 ${schema.enum.join('、')}`
  if (schema.type === 'string') {
    if (typeof value !== 'string') return `${name} 应为文字`
    if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) return `${name} 太长`
    if (typeof schema.minLength === 'number' && value.trim().length < schema.minLength) return `${name} 不能为空`
  } else if (schema.type === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) return `${name} 应为数字`
    if (value < Number(schema.minimum) || value > Number(schema.maximum)) return `${name} 应在 ${String(schema.minimum)} 到 ${String(schema.maximum)} 之间`
  } else if (schema.type === 'array') {
    if (!Array.isArray(value) || !value.length || new Set(value).size !== value.length) return `${name} 至少选一项，不能重复`
    for (const item of value) { const problem = argumentProblem(schema.items as Json, item, name); if (problem) return problem }
  } else if (schema.type === 'object') {
    if (!isObject(value)) return `${name} 应为对象`
    const properties = schema.properties as Record<string, Json>
    for (const key of (schema.required as string[] | undefined) ?? []) if (value[key] === undefined) return `缺少 ${key}`
    for (const [key, item] of Object.entries(value)) {
      if (!Object.hasOwn(properties, key)) return `没有 ${key} 这个参数`
      const problem = argumentProblem(properties[key], item, key)
      if (problem) return problem
    }
  }
  return null
}

export function createMcpServer(tools: readonly McpTool[], info: { name: string; version: string }) {
  const running = new Map<Id, AbortController>()

  /** One message in, at most one reply out; a notification gets none. */
  return async function handle(line: string): Promise<McpReply | null> {
    let message: unknown
    try { message = JSON.parse(line) } catch { return { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } } }
    if (!isObject(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } }
    const params = isObject(message.params) ? message.params : {}
    const id = message.id
    if (typeof id !== 'string' && typeof id !== 'number') {
      if (message.method === 'notifications/cancelled') running.get(params.requestId as Id)?.abort()
      return null
    }
    const reply = (result: Json): McpReply => ({ jsonrpc: '2.0', id, result })
    const refuse = (code: number, text: string): McpReply => ({ jsonrpc: '2.0', id, error: { code, message: text } })
    switch (message.method) {
      case 'initialize': {
        const asked = MCP_VERSIONS.find((version) => version === params.protocolVersion)
        return reply({ protocolVersion: asked ?? MCP_VERSIONS[0], capabilities: { tools: {} }, serverInfo: info, instructions: INSTRUCTIONS })
      }
      case 'ping': return reply({})
      case 'tools/list': return reply({ tools: tools.map(({ name, title, description, inputSchema }) => ({ name, title, description, inputSchema, annotations: { title, readOnlyHint: true, openWorldHint: false } })) })
      case 'tools/call': {
        const tool = tools.find((item) => item.name === params.name)
        if (!tool) return refuse(-32602, `没有 ${String(params.name)} 这个工具`)
        const args = params.arguments ?? {}
        // A wrong argument goes back as a tool result, so that the calling model can read it and try again.
        const problem = argumentProblem(tool.inputSchema, args)
        if (problem) return reply({ content: [{ type: 'text', text: problem }], isError: true })
        const abort = new AbortController()
        running.set(id, abort)
        try {
          const result = await tool.run(args as Json, abort.signal)
          return abort.signal.aborted ? null : reply({ content: [{ type: 'text', text: result.text }], ...(result.data ? { structuredContent: result.data } : {}), isError: !result.ok })
        } catch {
          return abort.signal.aborted ? null : reply({ content: [{ type: 'text', text: '这次没有成功，请稍后再试。' }], isError: true })
        } finally { running.delete(id) }
      }
      default: return refuse(-32601, 'Method not found')
    }
  }
}
