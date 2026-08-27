const test = require('node:test')
const assert = require('node:assert/strict')
const { initialMonitorState, monitorReducer, sortedObservations, sourceDisplayName } = require('../.test-build/monitor/store.js')

const observation = (id, observed_at) => ({ id, observed_at, retrieved_at: '2026-01-01T00:00:00Z' })

test('monitor starts with honest source-agnostic empty state', () => {
  assert.deepEqual(initialMonitorState.observations, [])
  assert.equal(initialMonitorState.selectedObservationId, null)
  assert.equal(initialMonitorState.feedHealthSummary.configuredSources, 0)
  assert.equal(initialMonitorState.feedHealthSummary.state, 'UNKNOWN')
  assert.deepEqual(initialMonitorState.filters, { region: 'ALL', source: 'ALL', verification: 'ALL', freshness: 'ALL', timeRange: '24H', minimumMagnitude: 'ALL', weatherSeverity: 'ALL', weatherUrgency: 'ALL', weatherCertainty: 'ALL', minimumCustomersAffected: 'ALL', outageStatus: 'ACTIVE', transportEventType: 'ALL', transportStatus: 'ACTIVE', transportSeverity: 'ALL', roadRegion: 'ALL' })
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

test('earthquake filters combine layer, source, freshness, time, verification, and magnitude', () => {
  const { filteredObservations } = require('../.test-build/monitor/store.js')
  const event = { ...observation('quake', '2026-08-22T11:30:00Z'), event_type: 'EARTHQUAKE', source_id: 'usgs-earthquake', freshness_state: 'RECENT', verification_state: 'SOURCE_REPORTED', properties: { magnitude: 4.2 } }
  const state = { ...initialMonitorState, observations: [event], enabledLayers: new Set(['earthquakes']), filters: { ...initialMonitorState.filters, source: 'usgs-earthquake', freshness: 'RECENT', verification: 'SOURCE_REPORTED', minimumMagnitude: '4', timeRange: '1H' } }
  assert.deepEqual(filteredObservations(state, Date.parse('2026-08-22T12:00:00Z')).map(({ id }) => id), ['quake'])
  assert.deepEqual(filteredObservations({ ...state, filters: { ...state.filters, minimumMagnitude: '5' } }, Date.parse('2026-08-22T12:00:00Z')), [])
})

test('weather layer coexists with earthquakes and suppresses expired alerts without fabricating map points', () => {
  const { filteredObservations } = require('../.test-build/monitor/store.js')
  const weather = { ...observation('weather', '2026-08-22T11:45:00Z'), event_type: 'WEATHER_ALERT', source_id: 'nws-alerts', freshness_state: 'LIVE', verification_state: 'SOURCE_REPORTED', latitude: null, longitude: null, geometry: { type: 'Polygon', coordinates: [[[-100, 35], [-99, 35], [-99, 36], [-100, 35]]] }, properties: { urgency: 'Immediate', certainty: 'Observed' }, severity: 'Severe' }
  const quake = { ...observation('quake', '2026-08-22T11:30:00Z'), event_type: 'EARTHQUAKE', source_id: 'usgs-earthquake', freshness_state: 'RECENT', verification_state: 'SOURCE_REPORTED', properties: { magnitude: 4.2 } }
  const state = { ...initialMonitorState, observations: [weather, quake], enabledLayers: new Set(['weather', 'earthquakes']), filters: { ...initialMonitorState.filters, timeRange: '1H' } }
  assert.deepEqual(filteredObservations(state, Date.parse('2026-08-22T12:00:00Z')).map(({ id }) => id), ['weather', 'quake'])
  assert.deepEqual(filteredObservations({ ...state, filters: { ...state.filters, freshness: 'STALE' }, observations: [{ ...weather, freshness_state: 'STALE' }] }, Date.parse('2026-08-22T12:00:00Z')).map(({ id }) => id), ['weather'])
})

test('layer toggles and source filter produce one canonical visible set', () => {
  const { filteredObservations } = require('../.test-build/monitor/store.js')
  const base = { observed_at: '2026-08-24T11:00:00Z', retrieved_at: '2026-08-24T11:01:00Z', freshness_state: 'LIVE', verification_state: 'SOURCE_REPORTED' }
  const quake = { ...base, id: 'q', event_type: 'EARTHQUAKE', source_id: 'usgs-earthquake', properties: { magnitude: 3 } }
  const weather = { ...base, id: 'w', event_type: 'WEATHER_ALERT', source_id: 'nws-alerts', severity: 'Severe', properties: { urgency: 'Immediate', certainty: 'Observed' } }
  const state = { ...initialMonitorState, observations: [quake, weather], enabledLayers: new Set(['earthquakes', 'weather']), filters: { ...initialMonitorState.filters, timeRange: 'ALL' } }
  assert.deepEqual(filteredObservations(state).map(item => item.id), ['q', 'w'])
  assert.deepEqual(filteredObservations({ ...state, enabledLayers: new Set(['weather']) }).map(item => item.id), ['w'])
  assert.deepEqual(filteredObservations({ ...state, filters: { ...state.filters, source: 'usgs-earthquake' } }).map(item => item.id), ['q'])
})

test('weather filters stay distinct and magnitude is earthquake-applicable only', () => {
  const { filteredObservations } = require('../.test-build/monitor/store.js')
  const base = { observed_at: '2026-08-24T11:00:00Z', retrieved_at: '2026-08-24T11:01:00Z', freshness_state: 'LIVE', verification_state: 'SOURCE_REPORTED' }
  const observations = [
    { ...base, id: 'q-low', event_type: 'EARTHQUAKE', source_id: 'usgs-earthquake', properties: { magnitude: 2 } },
    { ...base, id: 'w-match', event_type: 'WEATHER_ALERT', source_id: 'nws-alerts', severity: 'Severe', properties: { urgency: 'Immediate', certainty: 'Observed' } },
    { ...base, id: 'w-other', event_type: 'WEATHER_ALERT', source_id: 'nws-alerts', severity: 'Severe', properties: { urgency: 'Expected', certainty: 'Likely' } },
  ]
  const state = { ...initialMonitorState, observations, enabledLayers: new Set(['earthquakes', 'weather']), filters: { ...initialMonitorState.filters, timeRange: 'ALL', minimumMagnitude: '4', weatherSeverity: 'Severe', weatherUrgency: 'Immediate', weatherCertainty: 'Observed' } }
  assert.deepEqual(filteredObservations(state).map(item => item.id), ['w-match'])
  assert.deepEqual(filteredObservations({ ...state, filters: { ...state.filters, weatherUrgency: 'Expected', weatherCertainty: 'Likely' } }).map(item => item.id), ['w-other'])
})

test('time range uses canonical observed_at and composes with freshness', () => {
  const { filteredObservations } = require('../.test-build/monitor/store.js')
  const event = { id: 'q', observed_at: '2026-08-24T05:00:00Z', retrieved_at: '2026-08-24T11:59:00Z', event_type: 'EARTHQUAKE', source_id: 'usgs-earthquake', freshness_state: 'RECENT', verification_state: 'SOURCE_REPORTED', properties: { magnitude: 5 } }
  const state = { ...initialMonitorState, observations: [event], enabledLayers: new Set(['earthquakes']), filters: { ...initialMonitorState.filters, timeRange: '6H', freshness: 'RECENT' } }
  assert.deepEqual(filteredObservations(state, Date.parse('2026-08-24T12:00:01Z')), [])
  assert.equal(filteredObservations({ ...state, filters: { ...state.filters, timeRange: '12H' } }, Date.parse('2026-08-24T12:00:01Z')).length, 1)
})

test('thermal detections use shared layer/source/time/freshness filters without magnitude or NWS exclusions', () => {
  const { filteredObservations } = require('../.test-build/monitor/store.js')
  const fire = { ...observation('fire', '2026-08-24T11:45:00Z'), event_type: 'THERMAL_DETECTION', source_id: 'nasa-firms', freshness_state: 'LIVE', verification_state: 'SOURCE_REPORTED', properties: { confidence: 'n', frp: 12.8 } }
  const state = { ...initialMonitorState, observations: [fire], enabledLayers: new Set(['wildfires']), filters: { ...initialMonitorState.filters, source: 'nasa-firms', freshness: 'LIVE', timeRange: '1H', minimumMagnitude: '6', weatherSeverity: 'Extreme' } }
  assert.deepEqual(filteredObservations(state, Date.parse('2026-08-24T12:00:00Z')).map(item => item.id), ['fire'])
  assert.deepEqual(filteredObservations({ ...state, enabledLayers: new Set() }, Date.parse('2026-08-24T12:00:00Z')), [])
})


test('power outages use shared filters, impact threshold, lifecycle, and geometry truth', () => {
  const { filteredObservations } = require('../.test-build/monitor/store.js')
  const base = { observed_at: '2026-08-24T11:45:00Z', retrieved_at: '2026-08-24T11:46:00Z', event_type: 'POWER_OUTAGE', source_id: 'hydro-quebec-outages', freshness_state: 'LIVE', verification_state: 'SOURCE_REPORTED', latitude: null, longitude: null, geometry: null }
  const active = { ...base, id: 'active', status: 'ACTIVE', properties: { customers_affected: 1200, affected_area: 'Québec' } }
  const restored = { ...base, id: 'restored', status: 'RESTORED', properties: { customers_affected: 4000, affected_area: 'Laval' } }
  const state = { ...initialMonitorState, observations: [active, restored], enabledLayers: new Set(['power']), filters: { ...initialMonitorState.filters, timeRange: '1H', source: 'hydro-quebec-outages', minimumCustomersAffected: '1000' } }
  assert.deepEqual(filteredObservations(state, Date.parse('2026-08-24T12:00:00Z')).map(item => item.id), ['active'])
  assert.equal(active.geometry, null)
  assert.deepEqual(filteredObservations({ ...state, filters: { ...state.filters, minimumCustomersAffected: '10000' } }, Date.parse('2026-08-24T12:00:00Z')), [])
  assert.deepEqual(filteredObservations({ ...state, filters: { ...state.filters, outageStatus: 'RESTORED' } }, Date.parse('2026-08-24T12:00:00Z')).map(item => item.id), ['restored'])
})

test('source diagnostics preserve independent attribution without cross-source contamination', () => {
  const diagnostics = [
    { sourceId: 'usgs-earthquake', name: 'USGS', status: 'HEALTHY', error: null, cacheStatus: 'CURRENT', lastSuccessAt: '2026-08-24T20:00:00Z' },
    { sourceId: 'hydro-quebec-outages', name: 'Hydro-Québec — interruptions de service', status: 'DEGRADED', error: '404 marker unavailable', cacheStatus: 'AVAILABLE', lastSuccessAt: '2026-08-24T19:00:00Z' },
  ]
  const next = monitorReducer(initialMonitorState, { type: 'SET_SOURCE_DIAGNOSTICS', diagnostics })
  assert.equal(next.sourceDiagnostics[0].status, 'HEALTHY')
  assert.equal(next.sourceDiagnostics[0].error, null)
  assert.equal(next.sourceDiagnostics[1].sourceId, 'hydro-quebec-outages')
  assert.match(next.sourceDiagnostics[1].error, /404/)
  assert.equal(sourceDisplayName(next.sourceDiagnostics[1].name), 'HYDRO-QUÉBEC POWER')
  assert.notEqual(sourceDisplayName(next.sourceDiagnostics[1].name), 'USGS')
})


test('road events use independent shared and transport filters and hide cleared by default', () => {
  const { filteredObservations } = require('../.test-build/monitor/store.js')
  const base = { observed_at: '2026-08-24T11:45:00Z', retrieved_at: '2026-08-24T11:46:00Z', source_id: 'drivebc-open511', freshness_state: 'LIVE', verification_state: 'SOURCE_REPORTED', severity: 'MAJOR' }
  const active = { ...base, id: 'road-active', event_type: 'ROAD_CLOSURE', status: 'ACTIVE', latitude: 49.2, longitude: -123.1, geometry: { type: 'Point', coordinates: [-123.1, 49.2] }, properties: { road_name: 'Highway 1', area: 'Lower Mainland' } }
  const cleared = { ...base, id: 'road-cleared', event_type: 'CONSTRUCTION', status: 'CLEARED', latitude: null, longitude: null, geometry: null, properties: { road_name: 'Highway 3', area: 'Interior' } }
  const state = { ...initialMonitorState, observations: [active, cleared], enabledLayers: new Set(['roads']), filters: { ...initialMonitorState.filters, timeRange: '1H', source: 'drivebc-open511' } }
  assert.deepEqual(filteredObservations(state, Date.parse('2026-08-24T12:00:00Z')).map(item => item.id), ['road-active'])
  assert.deepEqual(filteredObservations({ ...state, filters: { ...state.filters, transportStatus: 'CLEARED', transportEventType: 'CONSTRUCTION', roadRegion: 'Interior' } }, Date.parse('2026-08-24T12:00:00Z')).map(item => item.id), ['road-cleared'])
  assert.equal(cleared.geometry, null)
})

test('zero-visible diagnosis identifies time exclusion and availability bounds', () => {
  const { observationVisibilityDiagnosis } = require('../.test-build/monitor/store.js')
  const cached = { id: 'cached', observed_at: '2026-08-20T12:00:00Z', retrieved_at: '2026-08-20T12:01:00Z', event_type: 'EARTHQUAKE', source_id: 'usgs-earthquake', freshness_state: 'STALE', verification_state: 'SOURCE_REPORTED', cache_state: 'AVAILABLE', properties: { magnitude: 4 } }
  const state = { ...initialMonitorState, observations: [cached], enabledLayers: new Set(['earthquakes']) }
  const diagnosis = observationVisibilityDiagnosis(state, Date.parse('2026-08-24T12:00:00Z'))
  assert.equal(diagnosis.cause, 'TIME_RANGE')
  assert.equal(diagnosis.totalAvailable, 1)
  assert.equal(diagnosis.visible, 0)
  assert.equal(diagnosis.newestAvailableAt, '2026-08-20T12:00:00.000Z')
})

test('show available cache changes only shared time range and preserves cache truth', () => {
  const cached = { id: 'cached', freshness_state: 'STALE', cache_state: 'AVAILABLE' }
  const state = { ...initialMonitorState, observations: [cached], filters: { ...initialMonitorState.filters, source: 'usgs-earthquake', verification: 'SOURCE_REPORTED', freshness: 'STALE' } }
  const recovered = monitorReducer(state, { type: 'SET_FILTER', key: 'timeRange', value: 'ALL' })
  assert.equal(recovered.filters.timeRange, 'ALL')
  assert.equal(recovered.filters.source, 'usgs-earthquake')
  assert.equal(recovered.filters.verification, 'SOURCE_REPORTED')
  assert.equal(recovered.filters.freshness, 'STALE')
  assert.equal(recovered.observations[0].freshness_state, 'STALE')
  assert.equal(recovered.observations[0].cache_state, 'AVAILABLE')
})

test('empty diagnosis does not mislabel another filter as time range', () => {
  const { observationVisibilityDiagnosis } = require('../.test-build/monitor/store.js')
  const recent = { id: 'recent', observed_at: '2026-08-24T11:30:00Z', retrieved_at: '2026-08-24T11:31:00Z', event_type: 'EARTHQUAKE', source_id: 'usgs-earthquake', freshness_state: 'LIVE', verification_state: 'SOURCE_REPORTED', cache_state: 'CURRENT', properties: { magnitude: 4 } }
  const base = { ...initialMonitorState, observations: [recent], enabledLayers: new Set(['earthquakes']) }
  assert.equal(observationVisibilityDiagnosis(initialMonitorState, Date.parse('2026-08-24T12:00:00Z')).cause, 'NO_DATA')
  assert.equal(observationVisibilityDiagnosis(base, Date.parse('2026-08-24T12:00:00Z')).cause, null)
  assert.equal(observationVisibilityDiagnosis({ ...base, filters: { ...base.filters, source: 'nws-alerts' } }, Date.parse('2026-08-24T12:00:00Z')).cause, 'SOURCE')
})

test('map and timeline recovery consume the same canonical visible set', () => {
  const { filteredObservations } = require('../.test-build/monitor/store.js')
  const cached = { id: 'cached', observed_at: '2026-08-20T12:00:00Z', retrieved_at: '2026-08-20T12:01:00Z', event_type: 'EARTHQUAKE', source_id: 'usgs-earthquake', freshness_state: 'STALE', verification_state: 'SOURCE_REPORTED', cache_state: 'AVAILABLE', properties: { magnitude: 4 } }
  const state = { ...initialMonitorState, observations: [cached], enabledLayers: new Set(['earthquakes']) }
  const recovered = monitorReducer(state, { type: 'SET_FILTER', key: 'timeRange', value: 'ALL' })
  const sharedVisible = filteredObservations(recovered, Date.parse('2026-08-24T12:00:00Z'))
  assert.deepEqual(sharedVisible.map(item => item.id), ['cached'])
})
