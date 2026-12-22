import { defineConfig } from 'vite'

/** Bundles the coach service into one Node file: dist-coach-flow/coach-service.mjs. */
export default defineConfig({
  publicDir: false,
  build: { ssr: 'server/coachFlow/index.ts', outDir: 'dist-coach-flow', emptyOutDir: true, target: 'node20', minify: false, rollupOptions: { output: { format: 'es', entryFileNames: 'coach-service.mjs', inlineDynamicImports: true } } },
  ssr: { noExternal: true, target: 'node' },
})
