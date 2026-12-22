import { coachConfigFromEnv } from './config'
import { createCoachService } from './server'

/** Entry of the bundled service; started by `pnpm coach:serve` (scripts/coach-flow/serve.mjs). */
const config = coachConfigFromEnv(process.env)
const service = createCoachService(config, { warm: true })
service.server.once('error', (error: NodeJS.ErrnoException) => {
  console.error(error.code === 'EADDRINUSE' ? `端口 ${config.port} 已被占用，教练服务可能已经在运行。` : `教练服务启动失败：${error.message}`)
  process.exit(1)
})
service.server.listen(config.port, '127.0.0.1', () => {
  console.log(`FormPilot 教练服务：http://127.0.0.1:${config.port}`)
  if (config.problem) console.log(`云端模型未启用：${config.problem}`)
  void service.usable().then((models) => {
    console.log(models.length ? `可用模型：${models.map((model) => model.info.label).join('、')}` : '没有可用的大模型，将用规则和知识库回答。')
    return service.warm(models)
  })
})
