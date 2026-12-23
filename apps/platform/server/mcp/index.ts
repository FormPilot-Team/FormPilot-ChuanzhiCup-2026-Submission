import { createInterface } from 'node:readline'
import { coachConfigFromEnv } from '../coachFlow/config'
import { createMcpServer } from './server'
import { createMcpTools } from './tools'

/** Entry of the bundled MCP server (`pnpm mcp:build` → dist-coach-flow/mcp-server.mjs), started by the MCP client. */
const config = coachConfigFromEnv(process.env)
const usable = async () => {
  const ready = await Promise.all(config.models.map((model) => model.ready(AbortSignal.timeout(1500))))
  return config.models.filter((_, index) => ready[index])
}
const handle = createMcpServer(createMcpTools(usable), { name: 'formpilot', version: '1.0.0' })

// The output belongs to the protocol: anything a library prints goes to the error stream.
console.log = console.error
createInterface({ input: process.stdin }).on('line', (line) => {
  if (line.trim()) void handle(line).then((reply) => { if (reply) process.stdout.write(`${JSON.stringify(reply)}\n`) })
})
