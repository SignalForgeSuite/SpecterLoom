export type RefreshTask = () => Promise<unknown>

export interface RefreshDiagnostic {
  source: string
  durationMs: number
  status: 'FULFILLED' | 'REJECTED'
}

export interface RefreshDiagnostics {
  sources: RefreshDiagnostic[]
  totalMs: number
}

/** Runs independent feeds concurrently and reports wall-clock time per feed. */
export async function runTimedRefreshes(
  tasks: ReadonlyArray<readonly [source: string, task: RefreshTask]>,
  now: () => number = () => performance.now(),
): Promise<{ results: PromiseSettledResult<unknown>[]; diagnostics: RefreshDiagnostics }> {
  const totalStarted = now()
  const measured = tasks.map(async ([source, task]) => {
    const started = now()
    try {
      const value = await task()
      return { value, diagnostic: { source, durationMs: now() - started, status: 'FULFILLED' as const } }
    } catch (reason) {
      return { reason, diagnostic: { source, durationMs: now() - started, status: 'REJECTED' as const } }
    }
  })
  const completed = await Promise.all(measured)
  return {
    results: completed.map(item => 'reason' in item ? { status: 'rejected', reason: item.reason } : { status: 'fulfilled', value: item.value }),
    diagnostics: { sources: completed.map(item => item.diagnostic), totalMs: now() - totalStarted },
  }
}
