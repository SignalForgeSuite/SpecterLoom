export type RefreshTask = () => Promise<unknown>

export interface RefreshDiagnostic {
  source: string
  startedAt: string
  endedAt: string
  durationMs: number
  status: 'FULFILLED' | 'REJECTED'
  retryCount: number
}

export interface RefreshDiagnostics {
  sources: RefreshDiagnostic[]
  totalMs: number
  observationReloadMs: number | null
}

/** Runs independent feeds concurrently and reports wall-clock time per feed. */
export async function runTimedRefreshes(
  tasks: ReadonlyArray<readonly [source: string, task: RefreshTask]>,
  now: () => number = () => performance.now(),
): Promise<{ results: PromiseSettledResult<unknown>[]; diagnostics: RefreshDiagnostics }> {
  const totalStarted = now()
  const measured = tasks.map(async ([source, task]) => {
    const started = now()
    const startedAt = new Date().toISOString()
    try {
      const value = await task()
      const retryCount = typeof value === 'object' && value !== null && 'retry_count' in value && typeof value.retry_count === 'number' ? value.retry_count : 0
      return { value, diagnostic: { source, startedAt, endedAt: new Date().toISOString(), durationMs: now() - started, status: 'FULFILLED' as const, retryCount } }
    } catch (reason) {
      return { reason, diagnostic: { source, startedAt, endedAt: new Date().toISOString(), durationMs: now() - started, status: 'REJECTED' as const, retryCount: 0 } }
    }
  })
  const completed = await Promise.all(measured)
  return {
    results: completed.map(item => 'reason' in item ? { status: 'rejected', reason: item.reason } : { status: 'fulfilled', value: item.value }),
    diagnostics: { sources: completed.map(item => item.diagnostic), totalMs: now() - totalStarted, observationReloadMs: null },
  }
}
