import { defineConfig } from 'vite'

// Relative paths, so the game works from any folder (GitHub Pages serves it under /paint-the-world/).
export default defineConfig({ base: './', build: { chunkSizeWarningLimit: 700 } })
