const test = require('node:test')
const assert = require('node:assert/strict')
const { compactEntityLabel, ENTITY_TYPES, ENTITY_VISUALS, entityTooltip } = require('../.test-build/graph/entityVisuals.js')

const entity = (entity_type, value) => ({ id: 1, investigation_id: 1, entity_type, value, normalized_value: value, attributes: null, created_at: '' })

test('shared visuals cover every supported entity type with stable key mappings', () => {
  assert.equal(ENTITY_TYPES.length, 19)
  assert.deepEqual(ENTITY_VISUALS.DOMAIN, { label: 'DOMAIN', color: '#e11d48', shape2D: 'diamond', legendSymbol: '◆', size3D: 7 })
  assert.equal(ENTITY_VISUALS.IP.color, '#38bdf8')
  assert.equal(ENTITY_VISUALS.IP.shape2D, 'ellipse')
  assert.equal(ENTITY_VISUALS.LOCATION.color, '#22c55e')
})

test('compact canvas labels never mutate or discard the full tooltip value', () => {
  const value = 'v=spf1 include:mail.example.com include:backup.example.com -all'
  const record = entity('DNS_RECORD', value)
  assert.ok(compactEntityLabel(record).endsWith('…'))
  assert.equal(record.value, value)
  assert.equal(entityTooltip(record), `DNS_RECORD\n${value}`)
})
