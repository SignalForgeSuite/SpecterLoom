const test = require('node:test')
const assert = require('node:assert/strict')
const { runTimedRefreshes } = require('../.test-build/monitor/refreshDiagnostics.js')

test('source refreshes start in parallel and record per-source and total timing', async () => {
  const started = []
  const releases = []
  const task = name => () => new Promise(resolve => { started.push(name); releases.push(resolve) })
  let clock = 0
  const pending = runTimedRefreshes([['USGS', task('USGS')], ['NWS', task('NWS')], ['FIRMS', task('FIRMS')]], () => clock)
  await Promise.resolve()
  assert.deepEqual(started, ['USGS', 'NWS', 'FIRMS'])
  clock = 1200; releases.forEach(resolve => resolve())
  const { diagnostics } = await pending
  assert.deepEqual(diagnostics.sources.map(item => item.durationMs), [1200, 1200, 1200])
  assert.equal(diagnostics.totalMs, 1200)
})

test('rejected source is isolated and retains its measured status', async () => {
  let clock = 0
  const { results, diagnostics } = await runTimedRefreshes([
    ['NWS', async () => { clock = 40; throw new Error('disconnect') }],
    ['USGS', async () => { clock = 60 }],
  ], () => clock)
  assert.equal(results[0].status, 'rejected')
  assert.equal(results[1].status, 'fulfilled')
  assert.deepEqual(diagnostics.sources.map(item => item.status), ['REJECTED', 'FULFILLED'])
})
