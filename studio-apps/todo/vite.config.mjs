import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { studioDev } from '@dewebprotocol/studio-dev'

export default defineConfig({
  base: './',
  plugins: [vue(), studioDev()]
})
