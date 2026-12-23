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
  build: {
    copyPublicDir: process.env.FORMPILOT_PACKAGE_PUBLIC !== 'manual',
    // React changes far less often than the pages: in a file of its own it stays in the browser's cache after an update.
    rollupOptions: { output: { manualChunks: (id) => (/[\\/]node_modules[\\/](\.pnpm[\\/][^\\/]+[\\/]node_modules[\\/])?(react|react-dom|scheduler)[\\/]/.test(id) ? 'react' : undefined) } },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    coverage: { reporter: ['text', 'html'] },
  },
})
