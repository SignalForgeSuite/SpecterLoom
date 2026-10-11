import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_')
  const runtime = globalThis as typeof globalThis & {
    process?: { env?: Record<string, string | undefined> }
  }
  const runtimeEnv = runtime.process?.env ?? {}
  const apiBaseUrl = env.VITE_API_BASE_URL ?? runtimeEnv.VITE_API_BASE_URL ?? (runtimeEnv.VERCEL ? '/api' : 'http://127.0.0.1:8000')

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
