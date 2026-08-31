const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { clusterCenter, isFirmsCluster, markerTooltip, selectionTarget } = require('../.test-build/monitor/mapInteraction.js')
const { initialMonitorState, monitorReducer } = require('../.test-build/monitor/store.js')

const observation = (id, eventType = 'EARTHQUAKE', latitude = 40, longitude = -120) => ({ id, event_type: eventType, entity_type: eventType === 'AIRCRAFT_TRACK' ? 'AIRCRAFT' : 'EVENT', label: `Event ${id}`, latitude, longitude })
const marker = items => ({ items })

test('single events route explicitly to observation selection without changing filters', () => {
  const item = observation('usgs:event.with:punctuation')
  assert.equal(selectionTarget(item), 'OBSERVATION')
  const before = { ...initialMonitorState, selectedTrackId: 'old-track', filters: { ...initialMonitorState.filters, timeRange: '7D' } }
  const after = monitorReducer(before, { type: 'SELECT', id: item.id })
  assert.equal(after.selectedObservationId, item.id)
  assert.equal(after.selectedTrackId, null)
  assert.strictEqual(after.filters, before.filters)
})

test('aircraft routes by explicit event and entity metadata rather than ID punctuation', () => {
  assert.equal(selectionTarget(observation('plainid', 'AIRCRAFT_TRACK')), 'AIRCRAFT')
  assert.equal(selectionTarget(observation('aircraft:looking.id', 'EARTHQUAKE')), 'OBSERVATION')
})

test('clusters are explicit FIRMS groups while individual FIRMS detections stay events', () => {
  const first = observation('firms-1', 'THERMAL_DETECTION')
  const second = observation('firms-2', 'THERMAL_DETECTION')
  assert.equal(isFirmsCluster(marker([first])), false)
  assert.equal(isFirmsCluster(marker([first, second])), true)
  assert.equal(isFirmsCluster(marker([first, observation('quake')])), false)
})

test('cluster tooltip reports count and action while event tooltip reports its label', () => {
  const items = [observation('one', 'THERMAL_DETECTION'), observation('two', 'THERMAL_DETECTION')]
  assert.equal(markerTooltip(marker(items)), '2 observations in this cluster · Click to zoom')
  assert.equal(markerTooltip(marker([items[0]])), 'Event one')
})

test('cluster expansion centers geographically including across the antimeridian', () => {
  const center = clusterCenter([observation('one', 'THERMAL_DETECTION', 10, 179), observation('two', 'THERMAL_DETECTION', 20, -179)])
  assert.equal(center.latitude, 15)
  assert.ok(Math.abs(Math.abs(center.longitude) - 180) < 1e-9)
})

test('2D marker handlers stop propagation and keep selection distinct from cluster zoom', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/monitor/MonitorMap.tsx'), 'utf8')
  const marker = source.match(/data-marker-kind=\{clustered[\s\S]*?<\/button>/)?.[0]
  assert.ok(marker)
  assert.match(marker, /onPointerDown=\{event => event\.stopPropagation\(\)\}/)
  assert.match(marker, /onPointerUp=\{event => event\.stopPropagation\(\)\}/)
  assert.match(marker, /event\.stopPropagation\(\); clustered \? expandCluster\(marker\.items\) : onSelect\(item\.id\)/)
  assert.doesNotMatch(marker, /clustered \? updateZoom/)
})

test('single marker selection has no camera mutation and high zoom exposes FIRMS individuals', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/monitor/MonitorMap.tsx'), 'utf8')
  assert.match(source, /if \(view\.zoom >= 6\) return points\.map\(item => \(\{ key: item\.id, items: \[item\]/)
  assert.match(source, /clustered \? expandCluster\(marker\.items\) : onSelect\(item\.id\)/)
  assert.doesNotMatch(source, /onSelect\(item\.id\)[^\n]*setView/)
})

test('map and timeline share selectedObservationId and inspector consumes selectedObservation', () => {
  const panels = fs.readFileSync(path.join(__dirname, '../src/monitor/MonitorPanels.tsx'), 'utf8')
  const context = fs.readFileSync(path.join(__dirname, '../src/monitor/MonitorContext.tsx'), 'utf8')
  assert.match(panels, /state\.selectedObservationId === item\.id/)
  assert.match(panels, /dispatch\(\{ type: 'SELECT', id: item\.id \}\)/)
  assert.match(context, /const selectedObservation = useMemo/)
  assert.match(panels, /selectedObservation \? <div className="inspector-scroll">/)
  assert.match(panels, /selectedTrack && fix \? <div className="inspector-scroll">/)
})
