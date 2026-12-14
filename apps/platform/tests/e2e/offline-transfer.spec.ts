import { test, expect, type Page } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { offlineFixtures } from '../helpers/offlineTransferFixtures'
import { STORAGE_KEYS } from '../../src/features/migration/storage'
import { buildTransfer, KINDS, type TrainingRecords } from '../../src/features/migration/format'
import { markOnboardingSeen } from './support/onboarding'

// These tests exercise actual download/upload and persistent browser storage using SYNTHETIC records.
// The adapter runs in desktop Edge; this is explicitly NOT Android WebView/SAF/device evidence.
let adapterServer: Server
let adapterUrl: string
test.beforeAll(async () => {
  adapterServer = createServer(async (request, response) => {
    const name = request.url === '/offline-transfer.js' ? 'offline-transfer.js' : request.url === '/' ? 'index.html' : null
    if (!name) { response.writeHead(404); response.end(); return }
    try {
      const bytes = await readFile(resolve('android-offline-transfer/app/src/main/assets', name))
      response.setHeader('Content-Type', name.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8')
      response.end(bytes)
    } catch { response.writeHead(500); response.end('Run pnpm migration:android-assets before this test') }
  })
  await new Promise<void>((done) => adapterServer.listen(0, '127.0.0.1', done))
  const address = adapterServer.address()
  if (!address || typeof address === 'string') throw new Error('Adapter server unavailable')
  adapterUrl = `http://127.0.0.1:${address.port}`
})
test.afterAll(async () => {
  adapterServer.closeAllConnections()
  await new Promise<void>((done, reject) => adapterServer.close((error) => error ? reject(error) : done()))
})

async function settings(page: Page) {
  await markOnboardingSeen(page)
  await page.goto('/me/settings')
  await expect(page.getByRole('heading', { name: '离线迁移训练记录' })).toBeVisible()
}
async function seed(page: Page, records: TrainingRecords) {
  await page.evaluate(({ keys, data }) => {
    for (const kind of ['warmup', 'routine', 'customAction'] as const) localStorage.setItem(keys[kind], JSON.stringify(data[kind]))
  }, { keys: STORAGE_KEYS, data: records })
}
async function stored(page: Page) {
  return page.evaluate((keys) => Object.fromEntries(Object.entries(keys).map(([kind, key]) => [kind, JSON.parse(localStorage.getItem(key) ?? '[]')])), STORAGE_KEYS)
}
const upload = (page: Page, text: string) => page.getByLabel('选择训练迁移文件').setInputFiles({ name: 'synthetic-training.json', mimeType: 'application/json', buffer: Buffer.from(text) })

test('synthetic file round trip: Web → shared Android adapter in desktop Edge → fresh Web; duplicate restore is safe', async ({ page, browser }, info) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await settings(page)
  const records = offlineFixtures()
  await seed(page, records)
  await page.getByRole('button', { name: '预览导出范围' }).click()
  await expect(page.getByTestId('transfer-export-preview')).toContainText('合成测试（synthetic）3 条')
  const firstDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: '确认导出文件' }).click()
  const webFile = info.outputPath('synthetic-web-export.json')
  await (await firstDownload).saveAs(webFile)
  expect(JSON.parse(await readFile(webFile, 'utf8')).records).toEqual(records)

  const adapterContext = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, recordVideo: { dir: info.outputPath('adapter-recording') } })
  const adapter = await adapterContext.newPage()
  adapter.on('pageerror', (error) => errors.push(error.message))
  const externalRequests: string[] = []
  adapter.on('request', (request) => { if (!request.url().startsWith(adapterUrl)) externalRequests.push(request.url()) })
  await adapter.goto(adapterUrl)
  await expect(adapter.getByText('桌面浏览器兼容性预检；此页面不构成 Android 实测')).toBeVisible()
  await adapter.getByLabel('选择训练迁移文件').setInputFiles(webFile)
  await expect(adapter.getByTestId('transfer-import-preview')).toContainText('准备新增 1 条')
  await adapter.screenshot({ path: info.outputPath('synthetic-adapter-import-preview.png'), fullPage: true })
  await expect.poll(async () => await stored(adapter)).toEqual(Object.fromEntries(KINDS.map((kind) => [kind, []])))
  await adapter.getByRole('button', { name: '确认合并训练记录' }).click()
  await adapter.reload()
  expect(await stored(adapter)).toEqual(records)
  await adapter.getByRole('button', { name: '预览导出范围' }).click()
  const secondDownload = adapter.waitForEvent('download')
  await adapter.getByRole('button', { name: '确认导出文件' }).click()
  const androidFile = info.outputPath('synthetic-adapter-export.json')
  await (await secondDownload).saveAs(androidFile)
  const returned = JSON.parse(await readFile(androidFile, 'utf8'))
  expect(returned.producer).toBe('android')
  expect(returned.records).toEqual(records)

  const freshContext = await browser.newContext({ recordVideo: { dir: info.outputPath('restore-recording') } })
  const fresh = await freshContext.newPage()
  await settings(fresh)
  await fresh.getByLabel('选择训练迁移文件').setInputFiles(androidFile)
  await fresh.getByRole('button', { name: '确认合并训练记录' }).click()
  await fresh.reload()
  expect(await stored(fresh)).toEqual(records)
  await fresh.getByLabel('选择训练迁移文件').setInputFiles(androidFile)
  await expect(fresh.getByTestId('transfer-import-preview')).toContainText('相同内容的重复记录：3 条')
  await fresh.getByRole('button', { name: '确认合并训练记录' }).click()
  expect(await stored(fresh)).toEqual(records)
  await fresh.screenshot({ path: info.outputPath('synthetic-restored-web.png'), fullPage: true })
  await adapter.screenshot({ path: info.outputPath('synthetic-adapter-mobile.png'), fullPage: true })
  for (const [kind, reportKind] of [['warmup', 'smart'], ['routine', 'routine'], ['customAction', 'custom']] as const) {
    await fresh.goto(`/report/${encodeURIComponent(records[kind][0].id)}`)
    await expect(fresh.getByTestId('report-summary')).toHaveAttribute('data-report-kind', reportKind)
    await expect(fresh.getByTestId('report-not-found')).toHaveCount(0)
    await expect(fresh.getByTestId('report-read-error')).toHaveCount(0)
    await fresh.screenshot({ path: info.outputPath(`synthetic-restored-${kind}-report.png`), fullPage: true })
  }
  expect(externalRequests).toEqual([])
  expect(errors).toEqual([])
  await adapterContext.close(); await freshContext.close()
})

test('preview cancel, conflict acknowledgement and malformed file preserve original history', async ({ page }) => {
  await settings(page)
  const records = offlineFixtures()
  await seed(page, records)
  const conflict = structuredClone(records)
  conflict.customAction[0].actionName = '冲突的合成动作'
  const text = JSON.stringify(buildTransfer(conflict))
  await upload(page, text)
  await expect(page.getByRole('button', { name: '确认合并训练记录' })).toBeDisabled()
  await page.getByRole('button', { name: '取消导入' }).click()
  expect(await stored(page)).toEqual(records)
  await upload(page, text)
  await page.getByRole('checkbox', { name: '我确认跳过以上冲突，保留本机记录' }).check()
  await page.getByRole('button', { name: '确认合并训练记录' }).click()
  expect(await stored(page)).toEqual(records)
  await upload(page, '{bad')
  await expect(page.getByRole('alert')).toContainText('不是有效的 JSON')
  expect(await stored(page)).toEqual(records)
})

test('native bridge event contract previews import and exports only after confirmation (desktop mock, not SAF)', async ({ page }) => {
  await page.addInitScript(() => {
    const host = window as unknown as Window & { FormPilotTransfer: { chooseImport(): void; exportJson(text: string): void }; exportCalls: string[]; chooseCalls: number }
    host.exportCalls = []; host.chooseCalls = 0
    host.FormPilotTransfer = { chooseImport() { host.chooseCalls += 1 }, exportJson(text) { host.exportCalls.push(text) } }
  })
  await page.goto(adapterUrl)
  await page.getByRole('button', { name: '选择迁移文件并预览' }).click()
  const text = JSON.stringify(buildTransfer(offlineFixtures()))
  await page.evaluate((detail) => window.dispatchEvent(new CustomEvent('formpilot-import', { detail })), text)
  await expect(page.getByTestId('transfer-import-preview')).toBeVisible()
  expect(await stored(page)).toEqual(Object.fromEntries(KINDS.map((kind) => [kind, []])))
  await page.getByRole('button', { name: '确认合并训练记录' }).click()
  await page.getByRole('button', { name: '预览导出范围' }).click()
  expect(await page.evaluate(() => (window as unknown as Window & { exportCalls: string[] }).exportCalls)).toEqual([])
  await page.getByRole('button', { name: '确认导出文件' }).click()
  const calls = await page.evaluate(() => (window as unknown as Window & { exportCalls: string[] }).exportCalls)
  expect(calls).toHaveLength(1)
  expect(JSON.parse(calls[0]).records).toEqual(offlineFixtures())
})
