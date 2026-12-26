import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [vue()],
  server: {
    fs: { allow: ['.', '../studio-apps/dev', '../studio-apps/format.mjs', '../studio-apps/release.mjs'] },
  },
  test: {
    environment: 'happy-dom',
    environmentOptions: {
      happyDOM: {
        url: 'https://gateway.deweb.world/'
      }
    },
    include: ['tests/**/*.test.mjs'],
    restoreMocks: true
  }
})
