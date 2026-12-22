// Builds and starts the coach service. Settings: .env.coach.local (see docs/ai-coach-agent/COACH_FLOW.md).
//   pnpm coach:serve            build, then run
//   pnpm coach:build            build only
import { execFileSync, spawn } from 'node:child_process'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..', '..')
execFileSync(process.execPath, [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '-c', 'vite.coach-flow.config.ts', '--logLevel', 'warn'], { cwd: root, stdio: 'inherit' })
if (!process.argv.includes('--build')) {
  const child = spawn(process.execPath, ['--env-file-if-exists=.env.coach.local', join('dist-coach-flow', 'coach-service.mjs')], { cwd: root, stdio: 'inherit' })
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
  child.on('exit', (code) => process.exit(code ?? 0))
}
