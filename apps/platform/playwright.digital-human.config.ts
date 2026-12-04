import { defineConfig, devices } from '@playwright/test'
import base from './playwright.config'

/** Browser integration only: generated geometry/synthetic pose never establish final media or human quality. */
export default defineConfig({
  ...base,
  testMatch: ['digital-human.spec.ts', 'issue75-digital-human.spec.ts'],
  outputDir: './test-results/digital-human',
  use: {
    ...base.use,
    video: process.env.FORMPILOT_RECORD_DEMO === '1' ? 'on' : 'retain-on-failure',
  },
  projects: [
    { name: 'chrome', use: { ...devices['Desktop Chrome'], channel: 'chrome', launchOptions: { executablePath: process.env.FORMPILOT_CHROME_BINARY }, viewport: { width: 1440, height: 900 } } },
    { name: 'edge', use: { ...devices['Desktop Chrome'], channel: 'msedge', viewport: { width: 1440, height: 900 } } },
  ],
})
