import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

if (!process.env.VITEST && process.env.FORMPILOT_PACKAGE_PUBLIC !== 'manual') {
  execFileSync(process.execPath, [resolve(import.meta.dirname, 'scripts/island/build.mjs')], { stdio: 'inherit' })
}

// Head-and-shoulder recognition and the short lessons are shared with the Android app; there is one copy in the repository.
const motionCore = resolve(import.meta.dirname, '../../packages/motion-core')

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      { find: /^@formpilot\/motion-core$/, replacement: `${motionCore}/src/index.js` },
      { find: '@formpilot/motion-core/lesson-runner', replacement: `${motionCore}/src/lesson-runner.js` },
      { find: '@formpilot/motion-core/lessons', replacement: `${motionCore}/lessons` },
      { find: '@formpilot/motion-core/test', replacement: `${motionCore}/test` },
    ],
  },
  server: { fs: { allow: [import.meta.dirname, motionCore] } },
  optimizeDeps: { include: ['three'] },
  build: { copyPublicDir: process.env.FORMPILOT_PACKAGE_PUBLIC !== 'manual' },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    coverage: { reporter: ['text', 'html'] },
  },
})
