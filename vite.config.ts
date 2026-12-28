import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

// `vite build --mode demo` makes one HTML file that carries the API and the database with it.
export default defineConfig(({ mode }) => ({
  plugins: [react(), ...(mode === 'demo' ? [viteSingleFile()] : [])],
  server: { proxy: { '/api': { target: 'http://127.0.0.1:8787', changeOrigin: false } } },
  // The server's content security policy allows fonts from its own address only, so none may be inlined
  build: { target: 'es2022', ...(mode === 'demo' ? {} : { assetsInlineLimit: 0 }), outDir: mode === 'demo' ? 'dist-demo' : 'dist', chunkSizeWarningLimit: 4000 },
}))
