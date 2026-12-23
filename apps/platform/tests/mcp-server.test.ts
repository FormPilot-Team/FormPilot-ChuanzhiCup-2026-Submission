import { describe, expect, it } from 'vitest'
import type { FlowModel } from '../server/coachFlow/models'
import { createMcpServer, type McpReply } from '../server/mcp/server'
import { createMcpTools } from '../server/mcp/tools'

/** FormPilot as MCP tools, called the way an MCP client does: one JSON-RPC line at a time. */
const model: FlowModel = { info: { label: '测试模型', location: 'local' }, ready: async () => true, complete: async () => '不用憋气，自然呼吸就好 [K1]。' }
const handle = createMcpServer(createMcpTools(async () => [model]), { name: 'formpilot', version: '1' })
const send = (method: string, params: unknown = {}, id: number | null = 1): Promise<McpReply | null> => handle(JSON.stringify({ jsonrpc: '2.0', ...(id === null ? {} : { id }), method, params }))
const call = async (name: string, args: unknown) => (await send('tools/call', { name, arguments: args }))!.result as { content: Array<{ text: string }>; structuredContent?: Record<string, unknown>; isError: boolean }
const PROFILE = { goals: ['mobility'], difficulties: ['sedentary'], regions: ['neck', 'shoulders'], preference: 'mixed', risk: 'none' }

describe('MCP server', () => {
  it('agrees on a version, lists its tools and stays silent on notifications', async () => {
    expect((await send('initialize', { protocolVersion: '2025-03-26' }))!.result).toMatchObject({ protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'formpilot' } })
    expect((await send('initialize', { protocolVersion: '1999-01-01' }))!.result!.protocolVersion).toBe('2025-06-18')
    expect(await send('notifications/initialized', {}, null)).toBeNull()
    const tools = (await send('tools/list'))!.result!.tools as Array<{ name: string; inputSchema: { type: string }; annotations: { readOnlyHint: boolean } }>
    expect(tools.map((tool) => tool.name)).toEqual(['search_knowledge', 'get_catalog', 'explain_game', 'recommend_training', 'ask_coach'])
    for (const tool of tools) expect(tool).toMatchObject({ inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } })
  })

  it('answers broken messages and unknown methods as the protocol asks', async () => {
    expect((await handle('{oops'))!.error!.code).toBe(-32700)
    expect((await handle('[]'))!.error!.code).toBe(-32600)
    expect((await send('resources/list'))!.error!.code).toBe(-32601)
    expect((await send('tools/call', { name: 'delete_everything' }))!.error!.code).toBe(-32602)
  })

  it('tells the calling model what is wrong with its arguments', async () => {
    for (const [args, text] of [[{}, '缺少 query'], [{ query: 5 }, '应为文字'], [{ query: 'x', topic: 'yoga' }, '只能是'], [{ query: 'x', user: '1' }, '没有 user']] as const) {
      const result = await call('search_knowledge', args)
      expect(result.isError).toBe(true)
      expect(result.content[0].text).toContain(text)
    }
    expect((await call('recommend_training', { ...PROFILE, minutes: 500 })).content[0].text).toContain('3 到 60')
    expect((await call('recommend_training', { ...PROFILE, difficulties: ['none', 'soreness'] })).isError).toBe(true)
  })

  it('searches the knowledge base with sources, and explains a game', async () => {
    expect((await call('search_knowledge', { query: '左右开弓似射雕 常见错误' })).content[0].text).toMatch(/\[K1\][\s\S]*出处：/u)
    expect((await call('explain_game', { game: '万物归匣' })).content[0].text).toContain('握拳抓起来')
    expect((await call('get_catalog', { kind: 'games' })).structuredContent!.games).toContain('节奏同行')
  })

  it('recommends within the time given, and holds back when somebody is unwell', async () => {
    const plan = await call('recommend_training', { ...PROFILE, minutes: 10 })
    expect(plan.structuredContent).toMatchObject({ status: 'ready', decisionOrigin: expect.stringContaining('fp-cdm') })
    expect((plan.structuredContent!.schedule as { minutes: number }).minutes).toBeLessThanOrEqual(10)
    const hold = await call('recommend_training', { ...PROFILE, risk: 'dizziness', minutes: 10 })
    expect(hold.structuredContent).toMatchObject({ status: 'safety_hold' })
    expect(hold.structuredContent).not.toHaveProperty('schedule')
  })

  it('runs the whole coaching workflow, safety rules first', async () => {
    const answer = await call('ask_coach', { question: '练的时候要不要憋气？' })
    expect(answer).toMatchObject({ isError: false, structuredContent: { source: 'llm', model: '测试模型' } })
    expect((answer.structuredContent!.steps as Array<{ id: string }>).map((step) => step.id)).toEqual(['safety', 'intent', 'knowledge', 'model', 'check'])
    expect((await call('ask_coach', { question: '我现在胸口闷，还能继续练吗' })).structuredContent).toMatchObject({ source: 'safety_rule', model: null })
  })
})
