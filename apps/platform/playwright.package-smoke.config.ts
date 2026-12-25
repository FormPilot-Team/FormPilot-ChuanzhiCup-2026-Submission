import { defineConfig, devices } from '@playwright/test'

/**
 * Smoke test of the finished program (NOT part of the default e2e run). Start it first without a window:
 *   FormPilot-V<version>.exe --server-only [--no-model]
 *   FP_PACKAGE_MODEL=1 pnpm exec playwright test -c playwright.package-smoke.config.ts   (leave the variable out with --no-model)
 * Checks what the other suites do not: the packed films, island games and voice really load, nothing is fetched from
 * the internet, and the coach answers with the local model or, without one, by its rules.
 */
export default defineConfig({
  testDir: './tests/package-smoke',
  testMatch: /.*\.pw\.ts$/,
  outputDir: './test-results-package-smoke',
  fullyParallel: false,
  workers: 1,
  reporter: 'line',
  timeout: 120_000,
  use: { baseURL: process.env.FP_PACKAGE_URL ?? 'http://localhost:4175', ...devices['Desktop Chrome'], channel: 'msedge', viewport: { width: 1440, height: 1000 } },
})
