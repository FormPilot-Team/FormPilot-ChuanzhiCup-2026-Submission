import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './app/App'
import './styles/index.css'
import './styles/web-v1.css'
import './styles/web-v1-platform.css'
import './styles/immersive.css'
import './styles/training-far.css'
import './styles/xray.css'
import './styles/air-ui.css'
import { allMemberTransferStorages } from './features/migration/memberStorage'
import { recoverInterruptedImport } from './features/migration/storage'

let recoveryError: string | undefined
let persistentStorage: Storage | undefined
try { persistentStorage = window.localStorage; persistentStorage.getItem('formpilot.offline-transfer-journal:v1') } catch { persistentStorage = undefined }
try { if (persistentStorage) for (const storage of allMemberTransferStorages(persistentStorage)) recoverInterruptedImport(storage) } catch (error) {
  recoveryError = `训练数据保护：${error instanceof Error ? error.message : '无法检查恢复日志'}。请保留浏览器数据，恢复存储可用后刷新；不要清除数据。`
}
createRoot(document.getElementById('root')!).render(recoveryError ? <main role="alert" style={{ padding: 32 }}>{recoveryError}</main> : (
  <StrictMode>
    <App />
  </StrictMode>
))
