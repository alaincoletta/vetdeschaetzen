import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    // three.js lands in its own lazily loaded chunk (see Hero.tsx); it is simply that big
    chunkSizeWarningLimit: 800,
  },
})
