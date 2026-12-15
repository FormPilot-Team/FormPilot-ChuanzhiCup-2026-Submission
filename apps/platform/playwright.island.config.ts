import { defineConfig } from '@playwright/test'
import config from './playwright.config'

// Other worktrees often serve a different platform on 4173. Never test against a foreign server.
const baseURL = 'http://127.0.0.1:4292'
export default defineConfig({
  ...config,
  testMatch: 'island.spec.ts',
  use: { ...config.use, baseURL },
  webServer: {
    command: 'pnpm exec vite preview --host 127.0.0.1 --port 4292 --strictPort',
    env: { FORMPILOT_PACKAGE_PUBLIC: 'manual' },
    url: baseURL,
    reuseExistingServer: false,
    timeout: 180000,
  },
})
