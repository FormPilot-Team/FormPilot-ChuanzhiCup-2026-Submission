import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

if (!process.env.VITEST && process.env.FORMPILOT_PACKAGE_PUBLIC !== 'manual') {
  execFileSync(process.execPath, [resolve(import.meta.dirname, 'scripts/island/build.mjs')], { stdio: 'inherit' })
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  optimizeDeps: { include: ['three'] },
  build: { copyPublicDir: process.env.FORMPILOT_PACKAGE_PUBLIC !== 'manual' },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    coverage: { reporter: ['text', 'html'] },
  },
})
