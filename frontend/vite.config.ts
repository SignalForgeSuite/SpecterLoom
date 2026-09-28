import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig(() => {
  const apiBaseUrl = process.env.VITE_API_BASE_URL ?? (process.env.VERCEL ? '/api' : 'http://127.0.0.1:8000')

  return {
    plugins: [
      react(),
      tailwindcss(),
    ],
    define: {
      'globalThis.__SPECTERLOOM_API_BASE_URL__': JSON.stringify(apiBaseUrl),
    },
  }
})
