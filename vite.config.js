import { defineConfig } from 'vite'
import path from 'path'
import { resolve } from 'path'

export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        config: resolve(__dirname, 'config.html'),
      },
    },
  },
  server: {
    https: false,
    host: '0.0.0.0',
    proxy: {
      '/transcribe': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true
      },
      '/api/config': {
        target: 'http://127.0.0.1:5002',
        changeOrigin: true
      }
    }
  }
})