import { createRoot } from 'react-dom/client'
import { OfflineTransferPanel, type AndroidTransferBridge } from '../../../components/settings/OfflineTransferPanel'
import { recoverInterruptedImport } from '../storage'

// This entry is a standalone offline validation app, not an Android training implementation.
const bridge = (window as Window & { FormPilotTransfer?: AndroidTransferBridge }).FormPilotTransfer
let error: string | undefined
try { recoverInterruptedImport(window.localStorage) } catch (failure) { error = failure instanceof Error ? failure.message : '训练数据恢复失败' }
createRoot(document.getElementById('root')!).render(error
  ? <main role="alert">数据保护：{error}。请保留应用数据，恢复可写状态后重新打开应用。</main>
  : <main><h1>FormPilot Android 离线迁移验证</h1><p>{bridge ? 'Android 本地适配程序' : '桌面浏览器兼容性预检；此页面不构成 Android 实测'}</p><OfflineTransferPanel producer="android" androidBridge={bridge} /></main>)
