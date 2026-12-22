import { coachConfigFromEnv } from './config'
import { createCoachService } from './server'

/** Entry of the bundled service; started by `pnpm coach:serve` (scripts/coach-flow/serve.mjs). */
const config = coachConfigFromEnv(process.env)
const service = createCoachService(config)
service.server.once('error', (error: NodeJS.ErrnoException) => {
  console.error(error.code === 'EADDRINUSE' ? `端口 ${config.port} 已被占用，教练服务可能已经在运行。` : `教练服务启动失败：${error.message}`)
  process.exit(1)
})
service.server.listen(config.port, '127.0.0.1', () => {
  console.log(`FormPilot 教练服务：http://127.0.0.1:${config.port}`)
  if (config.problem) console.log(`云端模型未启用：${config.problem}`)
  void service.usable().then(async (models) => {
    console.log(models.length ? `可用模型：${models.map((model) => model.info.label).join('、')}` : '没有可用的大模型，将用规则和知识库回答。')
    // Load the local model now, so the first question does not wait for it.
    const local = models.find((model) => model.info.location === 'local')
    if (!local || models[0] !== local) return
    const at = Date.now()
    try { await local.complete([{ role: 'user', content: '你好' }], { maxTokens: 1, signal: AbortSignal.timeout(180_000) }); console.log(`本机模型已载入，用时 ${Math.round((Date.now() - at) / 1000)} 秒`) } catch { console.log('本机模型还没载入，第一次回答会慢一些。') }
  })
})
