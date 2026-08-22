const test = require('node:test')
const assert = require('node:assert/strict')
const { initialMonitorState, monitorReducer, sortedObservations } = require('../.test-build/monitor/store.js')

const observation = (id, observed_at) => ({ id, observed_at, retrieved_at: '2026-01-01T00:00:00Z' })

test('monitor starts with honest source-agnostic empty state', () => {
  assert.deepEqual(initialMonitorState.observations, [])
  assert.equal(initialMonitorState.selectedObservationId, null)
  assert.equal(initialMonitorState.feedHealthSummary.configuredSources, 0)
  assert.equal(initialMonitorState.feedHealthSummary.state, 'UNKNOWN')
  assert.deepEqual(initialMonitorState.filters, { region: 'ALL', source: 'ALL', confidence: 'ALL', freshness: 'ALL', timeRange: '24H' })
})

test('filters update safely with no observations', () => {
  const state = monitorReducer(initialMonitorState, { type: 'SET_FILTER', key: 'timeRange', value: '7D' })
  assert.equal(state.filters.timeRange, '7D')
  assert.deepEqual(state.observations, [])
})

test('selection is cleared when replacement observations do not contain it', () => {
  const populated = { ...initialMonitorState, observations: [observation('one', '2026-01-01T00:00:00Z')], selectedObservationId: 'one' }
  assert.equal(monitorReducer(populated, { type: 'SET_OBSERVATIONS', observations: [] }).selectedObservationId, null)
})

test('normalized observations sort by observed time newest first', () => {
  assert.deepEqual(sortedObservations([observation('old', '2026-01-01T00:00:00Z'), observation('new', '2026-01-02T00:00:00Z')]).map(({ id }) => id), ['new', 'old'])
})
