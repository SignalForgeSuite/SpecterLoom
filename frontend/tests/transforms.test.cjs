const test = require('node:test')
const assert = require('node:assert/strict')
const { transformsForEntityType } = require('../.test-build/transforms/registry.js')
const { executeEntityTransform } = require('../.test-build/transforms/workflow.js')

const entity = (entity_type, id = 7) => ({ id, investigation_id: 3, entity_type, value: 'example.com', normalized_value: 'example.com', created_at: '' })
const ids = (type) => transformsForEntityType(type).map(({ id }) => id)

test('registry deterministically exposes only valid transforms', () => {
  assert.deepEqual(ids('DOMAIN'), ['dns', 'rdap', 'ct'])
  assert.deepEqual(ids('IP'), ['rdap'])
  assert.deepEqual(ids('HOST'), ['dns'])
  assert.deepEqual(ids('DNS_RECORD'), [])
  assert.deepEqual(ids('NETWORK'), [])
  assert.deepEqual(ids('CERTIFICATE'), [])
  assert.deepEqual(ids('BUSINESS'), ['geocode'])
  assert.deepEqual(ids('ADDRESS'), ['geocode'])
  assert.deepEqual(ids('PLACE'), ['geocode'])
  assert.deepEqual(ids('LOCATION'), [])
  assert.deepEqual(ids('EMAIL'), ['email-domain'])
  assert.deepEqual(ids('PHONE'), [])
  assert.deepEqual(ids('USERNAME'), [])
  assert.deepEqual(ids('PERSON'), [])
})

test('workflow requires an active investigation and selected entity', async () => {
  await assert.rejects(executeEntityTransform(null, entity('DOMAIN'), 'dns'), /Investigation unavailable/)
  await assert.rejects(executeEntityTransform(3, null, 'dns'), /Entity no longer exists/)
})

test('workflow rejects transforms not supplied by the registry', async () => {
  await assert.rejects(executeEntityTransform(3, entity('IP'), 'dns'), /Transform unsupported/)
})

test('successful transform reloads the complete persisted investigation', async () => {
  const calls = []
  const detail = { investigation: { id: 3 }, entities: [entity('DOMAIN')], relationships: [], evidence: [] }
  const result = await executeEntityTransform(3, entity('DOMAIN'), 'rdap', {
    dns: async () => { calls.push('dns') },
    rdap: async (investigationId, entityId) => { calls.push(`rdap:${investigationId}:${entityId}`) },
    ct: async () => {},
    geocode: async () => {},
    emailDomain: async () => {},
    reload: async (investigationId) => { calls.push(`reload:${investigationId}`); return detail },
  })
  assert.equal(result, detail)
  assert.deepEqual(calls, ['rdap:3:7', 'reload:3'])
})

test('DNS pivots identify the persisted origin entity to the backend', async () => {
  const calls = []
  await executeEntityTransform(3, entity('HOST', 11), 'dns', {
    dns: async (investigationId, value, entityId) => { calls.push(`dns:${investigationId}:${value}:${entityId}`) },
    rdap: async () => {},
    ct: async () => {},
    geocode: async () => {},
    emailDomain: async () => {},
    reload: async () => ({ investigation: { id: 3 }, entities: [], relationships: [], evidence: [] }),
  })
  assert.deepEqual(calls, ['dns:3:example.com:11'])
})

test('failed transform does not reload or replace existing graph state', async () => {
  const existingGraph = { entities: [entity('DOMAIN')] }
  let reloaded = false
  await assert.rejects(executeEntityTransform(3, entity('DOMAIN'), 'dns', {
    dns: async () => { throw new Error('DNS lookup failed') },
    rdap: async () => {},
    ct: async () => {},
    geocode: async () => {},
    emailDomain: async () => {},
    reload: async () => { reloaded = true; throw new Error('unexpected') },
  }), /DNS lookup failed/)
  assert.equal(reloaded, false)
  assert.equal(existingGraph.entities.length, 1)
})
