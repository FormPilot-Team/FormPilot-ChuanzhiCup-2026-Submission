import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { offlineFixtures } from '../helpers/offlineTransferFixtures'
import { STORAGE_KEYS } from '../../src/features/migration/storage'
import { buildTransfer, KINDS, type TrainingRecords } from '../../src/features/migration/format'
import { markOnboardingSeen } from './support/onboarding'

// Real download, upload and persistent browser storage, with SYNTHETIC records.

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

test('synthetic file round trip: one browser → a fresh browser; duplicate restore is safe', async ({ page, browser }, info) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await settings(page)
  const records = offlineFixtures()
  await seed(page, records)
  await page.getByRole('button', { name: '预览导出范围' }).click()
  await expect(page.getByTestId('transfer-export-preview')).toContainText('合成测试（synthetic）3 条')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '确认导出文件' }).click()
  const file = info.outputPath('synthetic-web-export.json')
  await (await download).saveAs(file)
  const exported = JSON.parse(await readFile(file, 'utf8'))
  expect(exported.producer).toBe('web')
  expect(exported.records).toEqual(records)

  const freshContext = await browser.newContext()
  const fresh = await freshContext.newPage()
  fresh.on('pageerror', (error) => errors.push(error.message))
  await settings(fresh)
  await fresh.getByLabel('选择训练迁移文件').setInputFiles(file)
  await expect(fresh.getByTestId('transfer-import-preview')).toContainText('准备新增 1 条')
  await expect.poll(async () => await stored(fresh)).toEqual(Object.fromEntries(KINDS.map((kind) => [kind, []])))
  await fresh.getByRole('button', { name: '确认合并训练记录' }).click()
  await fresh.reload()
  expect(await stored(fresh)).toEqual(records)
  await fresh.getByLabel('选择训练迁移文件').setInputFiles(file)
  await expect(fresh.getByTestId('transfer-import-preview')).toContainText('相同内容的重复记录：3 条')
  await fresh.getByRole('button', { name: '确认合并训练记录' }).click()
  expect(await stored(fresh)).toEqual(records)
  for (const [kind, reportKind] of [['warmup', 'smart'], ['routine', 'routine'], ['customAction', 'custom']] as const) {
    await fresh.goto(`/report/${encodeURIComponent(records[kind][0].id)}`)
    await expect(fresh.getByTestId('report-summary')).toHaveAttribute('data-report-kind', reportKind)
    await expect(fresh.getByTestId('report-not-found')).toHaveCount(0)
    await expect(fresh.getByTestId('report-read-error')).toHaveCount(0)
  }
  expect(errors).toEqual([])
  await freshContext.close()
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
