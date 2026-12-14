import { createServer } from 'vite'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const platform = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const server = await createServer({ configFile: false, root: platform, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true }, appType: 'custom' })
try {
  const { transferJsonSchema, buildTransfer } = await server.ssrLoadModule('/src/features/migration/format.ts')
  const { offlineFixtures } = await server.ssrLoadModule('/tests/helpers/offlineTransferFixtures.ts')
  const output = path.join(platform, 'docs/offline-transfer')
  await mkdir(output, { recursive: true })
  await writeFile(path.join(output, 'schema-v1.json'), `${JSON.stringify(transferJsonSchema(), null, 2)}\n`)
  await writeFile(path.join(output, 'synthetic-example-v1.json'), `${JSON.stringify(buildTransfer(offlineFixtures(), 'web', new Date('2026-11-29T01:00:00Z'), 'Asia/Shanghai'), null, 2)}\n`)
  console.log('Wrote schema-v1.json and synthetic-example-v1.json (synthetic test data only)')
} finally { await server.close() }
