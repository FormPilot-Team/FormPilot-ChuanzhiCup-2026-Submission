import { defineConfig } from 'vite'

/** Bundles the coach service, or with `--mode mcp` the MCP server, into one Node file in dist-coach-flow. */
export default defineConfig(({ mode }) => {
  const [entry, file] = mode === 'mcp' ? ['server/mcp/index.ts', 'mcp-server.mjs'] : ['server/coachFlow/index.ts', 'coach-service.mjs']
  return {
    publicDir: false,
    build: { ssr: entry, outDir: 'dist-coach-flow', emptyOutDir: false, target: 'node20', minify: false, rollupOptions: { output: { format: 'es', entryFileNames: file, inlineDynamicImports: true } } },
    ssr: { noExternal: true, target: 'node' },
  }
})
