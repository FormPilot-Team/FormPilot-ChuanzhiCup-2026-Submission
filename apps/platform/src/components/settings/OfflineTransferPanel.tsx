import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { WORKSHOP_PATH } from '../../app/routes'
import { downloadJson } from '../../features/workshop/download'
import { buildTransfer, canonical, KINDS, LABELS, MAX_TRANSFER_BYTES, summarize, type RecordKind, type TransferPackage } from '../../features/migration/format'
import { memberTransferStorage } from '../../features/migration/memberStorage'
import { applyImport, LIMITS, previewImport, readTransferRecords, selectKinds, type ImportPreview, type TransferStorage } from '../../features/migration/storage'

export interface AndroidTransferBridge { chooseImport(): void; exportJson(text: string): void }
interface Props { producer?: 'web' | 'android'; storage?: TransferStorage; androidBridge?: AndroidTransferBridge }
const message = (error: unknown) => error instanceof Error ? error.message : '操作失败，请重试；不要清除原有数据。'
const range = (first: number | null, last: number | null) => first === null || last === null ? '没有记录' : `${new Date(first).toISOString()} 至 ${new Date(last).toISOString()}（UTC；记录时间未转换）`

function PackageSummary({ transfer }: { transfer: TransferPackage }) {
  const summary = summarize(transfer.records)
  return <div>
    <ul>{KINDS.map((kind) => <li key={kind}>{LABELS[kind]}：{summary.counts[kind]} 条</li>)}</ul>
    <p>训练开始时间范围：{range(summary.first, summary.last)}</p>
    <p>原记录来源：实时采集标记（live）{summary.sources.live} 条；合成测试（synthetic）{summary.sources.synthetic} 条；演示（demo）{summary.sources.demo} 条。来源标记由原设备记录，不代表真实性认证。</p>
    <p>导出设备：{transfer.producer === 'web' ? 'Web' : 'Android'}；导出时间：{transfer.exportedAt}；原设备时区提示：{transfer.timeZone}。</p>
  </div>
}

/** All reads and writes require an explicit button/file action. Neither mount nor file selection writes history. */
export function OfflineTransferPanel({ producer = 'web', storage: storageProp, androidBridge }: Props) {
  const [selected, setSelected] = useState<RecordKind[]>([...KINDS])
  const [exportPreview, setExportPreview] = useState<TransferPackage | null>(null)
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null)
  const [skipConflicts, setSkipConflicts] = useState(false)
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null)
  const [reading, setReading] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const readGeneration = useRef(0)
  const storage = () => storageProp ?? memberTransferStorage(window.localStorage)

  const acceptText = (text: string) => {
    setImportPreview(null); setExportPreview(null); setSkipConflicts(false); setNotice(null)
    try { setImportPreview(previewImport(text, storage())) }
    catch (error) { setNotice({ error: true, text: message(error) }) }
  }

  useEffect(() => {
    const changed = () => {
      setImportPreview(null); setExportPreview(null); setSkipConflicts(false)
      setNotice({ error: true, text: '其他页面更新了本地数据，请重新预览。' })
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [])

  useEffect(() => {
    if (!androidBridge) return
    const received = (event: Event) => {
      const detail: unknown = (event as CustomEvent).detail
      if (typeof detail === 'string') {
        setImportPreview(null); setExportPreview(null); setSkipConflicts(false); setNotice(null)
        try { setImportPreview(previewImport(detail, storageProp ?? memberTransferStorage(window.localStorage))) }
        catch (error) { setNotice({ error: true, text: message(error) }) }
      }
    }
    const nativeError = (event: Event) => setNotice({ error: true, text: String((event as CustomEvent).detail) })
    const saved = () => setNotice({ error: false, text: '迁移文件已由 Android 保存。' })
    window.addEventListener('formpilot-import', received)
    window.addEventListener('formpilot-error', nativeError)
    window.addEventListener('formpilot-exported', saved)
    return () => { window.removeEventListener('formpilot-import', received); window.removeEventListener('formpilot-error', nativeError); window.removeEventListener('formpilot-exported', saved) }
  }, [androidBridge, storageProp])

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const generation = ++readGeneration.current
    setReading(true); setImportPreview(null); setExportPreview(null); setNotice(null)
    try {
      if (file.size > MAX_TRANSFER_BYTES) throw new Error('文件超过 20 MB 上限。')
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      if (generation === readGeneration.current) acceptText(text)
    } catch (error) { if (generation === readGeneration.current) setNotice({ error: true, text: message(error) }) }
    finally { if (generation === readGeneration.current) setReading(false) }
  }

  const prepareExport = () => {
    setNotice(null); setImportPreview(null); setExportPreview(null)
    try { setExportPreview(buildTransfer(selectKinds(readTransferRecords(storage()), selected), producer)) }
    catch (error) { setNotice({ error: true, text: message(error) }) }
  }
  const confirmExport = () => {
    if (!exportPreview) return
    try {
      const current = selectKinds(readTransferRecords(storage()), selected)
      if (canonical(current) !== canonical(exportPreview.records)) throw new Error('数据已变化，请重新预览后导出。')
      if (androidBridge) androidBridge.exportJson(JSON.stringify(exportPreview, null, 2))
      else { downloadJson(`formpilot-training-${new Date().toISOString().replace(/[:.]/gu, '-')}.json`, exportPreview); setNotice({ error: false, text: '已生成迁移文件，请保管好文件。' }) }
      setExportPreview(null)
    } catch (error) { setNotice({ error: true, text: message(error) }) }
  }
  const confirmImport = () => {
    if (!importPreview) return
    try {
      applyImport(importPreview, storage(), skipConflicts)
      const added = KINDS.reduce((sum, kind) => sum + importPreview.added[kind], 0)
      setNotice({ error: false, text: `导入完成：新增 ${added} 条，跳过 ${importPreview.duplicates} 条重复和 ${importPreview.conflicts.length} 条冲突。本机原有记录已保留。` })
      setImportPreview(null); setSkipConflicts(false)
    } catch (error) { setNotice({ error: true, text: message(error) }); setImportPreview(null) }
  }

  return <section className="panel glass card" style={{ marginTop: 24, overflowWrap: 'anywhere' }} aria-labelledby="offline-transfer-title" data-testid="offline-transfer">
    <div className="panel-title"><div><h3 id="offline-transfer-title">离线迁移训练记录</h3><p>手动保存文件，在 Web 与 Android 间搬运训练历史。</p></div></div>
    <p>请先结束训练，并关闭其他训练页面。文件只包含训练记录及已有报告所需的汇总数据，不包含摄像头原始画面、账号密钥或 AI 对话；迁移功能不会上传数据。</p>
    <p>报告由接收端依据保存的记录生成。缺失的采集证据不会补造，跨版本报告展示可能不同。动作定义与训练历史分别迁移。</p>
    {producer === 'web' ? <p><a href={WORKSHOP_PATH}>前往动作工坊，使用现有的动作文件导入 / 导出功能 →</a></p> : <p>此程序只验证训练记录迁移，不提供训练或动作编辑功能。</p>}
    <fieldset style={{ margin: '16px 0' }}><legend>要导出的训练类型</legend>
      {KINDS.map((kind) => <label key={kind} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, margin: '8px 20px 8px 0' }}>
        <input type="checkbox" checked={selected.includes(kind)} onChange={(event) => { setSelected(event.target.checked ? [...selected, kind] : selected.filter((item) => item !== kind)); setExportPreview(null) }} />{LABELS[kind]}
      </label>)}
    </fieldset>
    <div className="report-actions" style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
      <button type="button" className="btn btn-secondary" disabled={!selected.length || reading} onClick={prepareExport}>预览导出范围</button>
      <button type="button" className="btn btn-secondary" disabled={reading} onClick={() => androidBridge ? androidBridge.chooseImport() : input.current?.click()}>选择迁移文件并预览</button>
      <input ref={input} type="file" accept="application/json,.json" aria-label="选择训练迁移文件" onChange={onFile} hidden />
    </div>
    {reading ? <p role="status">正在读取文件…</p> : null}
    {notice ? <p role={notice.error ? 'alert' : 'status'} className="notice" style={{ marginTop: 16 }}>{notice.text}</p> : null}
    {exportPreview ? <div style={{ marginTop: 20 }} data-testid="transfer-export-preview"><h4>确认导出范围</h4><PackageSummary transfer={exportPreview} />
      <p>文件会包含以上训练信息。请仅交给你信任的接收设备。</p>
      <button type="button" className="btn btn-primary" onClick={confirmExport}>确认导出文件</button>{' '}
      <button type="button" className="btn btn-secondary" onClick={() => setExportPreview(null)}>取消导出</button>
    </div> : null}
    {importPreview ? <div style={{ marginTop: 20 }} data-testid="transfer-import-preview"><h4>导入前确认</h4><PackageSummary transfer={importPreview.transfer} />
      <p>相同内容的重复记录：{importPreview.duplicates} 条；编号相同但内容或训练类型不同的冲突：{importPreview.conflicts.length} 条。</p>
      <ul>{KINDS.map((kind) => <li key={kind}>{LABELS[kind]}：准备新增 {importPreview.added[kind]} 条；合并后 {importPreview.next[kind].length} / {LIMITS[kind]} 条。</li>)}</ul>
      {importPreview.conflicts.length ? <div><ul style={{ maxHeight: 180, overflow: 'auto' }}>{importPreview.conflicts.map((conflict, index) => <li key={`${conflict.id}-${index}`}>{LABELS[conflict.kind]}：{conflict.id}（本机类型：{LABELS[conflict.existingKind]}）</li>)}</ul>
        <label><input type="checkbox" checked={skipConflicts} onChange={(event) => setSkipConflicts(event.target.checked)} /> 我确认跳过以上冲突，保留本机记录</label></div> : null}
      {importPreview.overLimit.map((error) => <p role="alert" key={error}>{error}</p>)}
      <p>只新增通过校验的记录，不覆盖本机历史，也不删除旧记录来腾出数量。原有评分、计次、时间和来源保持不变。</p>
      <button type="button" className="btn btn-primary" disabled={Boolean(importPreview.overLimit.length || (importPreview.conflicts.length && !skipConflicts))} onClick={confirmImport}>确认合并训练记录</button>{' '}
      <button type="button" className="btn btn-secondary" onClick={() => { setImportPreview(null); setSkipConflicts(false) }}>取消导入</button>
    </div> : null}
  </section>
}
