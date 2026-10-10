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
  const inspectionPreview = runtimeEnv.VERCEL === '1' && runtimeEnv.VERCEL_GIT_COMMIT_REF === 'fix/preview-inspection-20261010'

  return {
    plugins: [
      react(),
      tailwindcss(),
    ],
    define: {
      'globalThis.__SPECTERLOOM_API_BASE_URL__': JSON.stringify(apiBaseUrl),
      'globalThis.__SPECTERLOOM_INSPECTION_MODE__': JSON.stringify(inspectionPreview),
    },
  }
})
