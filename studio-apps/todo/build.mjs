import { build } from 'vite'
import vue from '@vitejs/plugin-vue'

await build({
  configFile: false,
  plugins: [vue()],
  base: './',
  build: { modulePreload: false, cssCodeSplit: false }
})

// Validate the existing snapshot with the actual reader before changing the binding.
// No record needs rewriting. Older writers would discard planning fields on edit.
await build({
  configFile: false,
  build: {
    emptyOutDir: false,
    lib: { entry: 'src/upgrade.mjs', formats: ['iife'], name: 'TodoUpgrade', fileName: () => 'migrations/1-2.js' }
  }
})
