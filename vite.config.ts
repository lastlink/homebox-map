import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueDevTools from 'vite-plugin-vue-devtools'

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue(), vueDevTools()],
  // Built with relative paths, so the same build serves at /map/ in the Docker image or at any other path (the dev
  // server treats it as /).
  base: './',
  // The dev proxy (dev/docker-compose.yml) forwards to this port, so it must not move to another.
  server: { host: '127.0.0.1', port: 5180, strictPort: true },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
