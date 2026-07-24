import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // SPA fallback: serve index.html for client-side routes like
    // /auth/callback, /join, /meet/:roomId so deep links & refreshes work.
    historyApiFallback: true,
  },
})
