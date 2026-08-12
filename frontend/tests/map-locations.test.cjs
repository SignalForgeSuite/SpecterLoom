const test = require('node:test')
const assert = require('node:assert/strict')
const { locationMarkers } = require('../.test-build/utils/mapLocations.js')

const entity = (id, entity_type, value, attributes = null) => ({ id, investigation_id: 7, entity_type, value, normalized_value: value, attributes, created_at: '2026-01-01T00:00:00Z' })
const relationship = (source, target) => ({ id: 1, investigation_id: 7, source_entity_id: source, target_entity_id: target, relationship_type: 'GEOCODES_TO', created_at: '2026-01-01T00:00:00Z' })

test('valid LOCATION entities become markers with persisted relationship context', () => {
  const address = entity(1, 'ADDRESS', '100 Main St')
  const location = entity(2, 'LOCATION', '100 Main St, Fort Worth', JSON.stringify({ latitude: 32.75, longitude: -97.33 }))
  const markers = locationMarkers([address, location], [relationship(1, 2)])
  assert.equal(markers.length, 1)
  assert.deepEqual([markers[0].latitude, markers[0].longitude], [32.75, -97.33])
  assert.deepEqual(markers[0].related.map((item) => item.id), [1])
})

test('malformed and out-of-range LOCATION coordinates are skipped', () => {
  const malformed = entity(1, 'LOCATION', 'bad', '{')
  const outOfRange = entity(2, 'LOCATION', 'bad latitude', JSON.stringify({ latitude: 91, longitude: 10 }))
  assert.deepEqual(locationMarkers([malformed, outOfRange], []), [])
})
