const test = require('node:test')
const assert = require('node:assert/strict')
const { initialMonitorState, monitorReducer, sortedObservations } = require('../.test-build/monitor/store.js')

const observation = (id, observed_at) => ({ id, observed_at, retrieved_at: '2026-01-01T00:00:00Z' })

test('monitor starts with honest source-agnostic empty state', () => {
  assert.deepEqual(initialMonitorState.observations, [])
  assert.equal(initialMonitorState.selectedObservationId, null)
  assert.equal(initialMonitorState.feedHealthSummary.configuredSources, 0)
  assert.equal(initialMonitorState.feedHealthSummary.state, 'UNKNOWN')
  assert.deepEqual(initialMonitorState.filters, { region: 'ALL', source: 'ALL', confidence: 'ALL', freshness: 'ALL', timeRange: '24H', minimumMagnitude: 'ALL' })
})

test('filters update safely with no observations', () => {
  const state = monitorReducer(initialMonitorState, { type: 'SET_FILTER', key: 'timeRange', value: '7D' })
  assert.equal(state.filters.timeRange, '7D')
  assert.deepEqual(state.observations, [])
})

test('projection changes preserve the shared observation selection and filters', () => {
  const selected = { ...initialMonitorState, selectedObservationId: 'quake', filters: { ...initialMonitorState.filters, timeRange: '7D' } }
  const globe = monitorReducer(selected, { type: 'SET_PROJECTION', projection: 'GLOBE' })
  assert.equal(globe.projection, 'GLOBE')
  const abstract = monitorReducer(globe, { type: 'SET_PROJECTION', projection: 'ABSTRACT_3D' })
  assert.equal(abstract.projection, 'ABSTRACT_3D')
  assert.equal(abstract.selectedObservationId, selected.selectedObservationId)
  assert.equal(globe.selectedObservationId, 'quake')
  assert.equal(globe.filters.timeRange, '7D')
})

test('selection is cleared when replacement observations do not contain it', () => {
  const populated = { ...initialMonitorState, observations: [observation('one', '2026-01-01T00:00:00Z')], selectedObservationId: 'one' }
  assert.equal(monitorReducer(populated, { type: 'SET_OBSERVATIONS', observations: [] }).selectedObservationId, null)
})

test('normalized observations sort by observed time newest first', () => {
  assert.deepEqual(sortedObservations([observation('old', '2026-01-01T00:00:00Z'), observation('new', '2026-01-02T00:00:00Z')]).map(({ id }) => id), ['new', 'old'])
})

test('earthquake filters combine layer, source, freshness, time, confidence, and magnitude', () => {
  const { filteredObservations } = require('../.test-build/monitor/store.js')
  const event = { ...observation('quake', '2026-08-22T11:30:00Z'), event_type: 'EARTHQUAKE', source_id: 'usgs-earthquake', freshness_state: 'RECENT', confidence: null, properties: { magnitude: 4.2 } }
  const state = { ...initialMonitorState, observations: [event], enabledLayers: new Set(['earthquakes']), filters: { ...initialMonitorState.filters, source: 'usgs-earthquake', freshness: 'RECENT', confidence: 'UNKNOWN', minimumMagnitude: '4.0', timeRange: '1H' } }
  assert.deepEqual(filteredObservations(state, Date.parse('2026-08-22T12:00:00Z')).map(({ id }) => id), ['quake'])
  assert.deepEqual(filteredObservations({ ...state, filters: { ...state.filters, minimumMagnitude: '5.0' } }, Date.parse('2026-08-22T12:00:00Z')), [])
})

test('weather layer coexists with earthquakes and suppresses expired alerts without fabricating map points', () => {
  const { filteredObservations } = require('../.test-build/monitor/store.js')
  const weather = { ...observation('weather', '2026-08-22T11:45:00Z'), event_type: 'WEATHER_ALERT', source_id: 'nws-alerts', freshness_state: 'LIVE', confidence: null, latitude: null, longitude: null, geometry: { type: 'Polygon', coordinates: [[[-100, 35], [-99, 35], [-99, 36], [-100, 35]]] }, properties: {}, severity: 'Severe' }
  const quake = { ...observation('quake', '2026-08-22T11:30:00Z'), event_type: 'EARTHQUAKE', source_id: 'usgs-earthquake', freshness_state: 'RECENT', confidence: null, properties: { magnitude: 4.2 } }
  const state = { ...initialMonitorState, observations: [weather, quake], enabledLayers: new Set(['weather', 'earthquakes']), filters: { ...initialMonitorState.filters, timeRange: '1H' } }
  assert.deepEqual(filteredObservations(state, Date.parse('2026-08-22T12:00:00Z')).map(({ id }) => id), ['weather', 'quake'])
  assert.deepEqual(filteredObservations({ ...state, observations: [{ ...weather, freshness_state: 'STALE' }] }, Date.parse('2026-08-22T12:00:00Z')), [])
})
