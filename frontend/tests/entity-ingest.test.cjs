const test = require('node:test')
const assert = require('node:assert/strict')
const { addInvestigationEntity, uploadInvestigationImage } = require('../.test-build/api.js')

const ok = (body = {}) => ({ ok: true, json: async () => body })

test('location entities use allowlisted manual ingestion endpoint', async () => {
  for (const entity_type of ['BUSINESS', 'ADDRESS', 'PLACE']) {
    const calls = []
    global.fetch = async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return ok({}) }
    await addInvestigationEntity(12, { entity_type, value: ' Test value ' })
    assert.equal(calls[0].url, 'http://127.0.0.1:8000/investigations/12/entities')
    assert.equal(calls[0].body.source_name, 'Manual Investigation Entry')
  }
})

test('contact entities use contact ingestion and preserve supplied provenance', async () => {
  for (const entity_type of ['EMAIL', 'PHONE', 'USERNAME', 'PERSON']) {
    const calls = []
    global.fetch = async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return ok({}) }
    await addInvestigationEntity(12, { entity_type, value: 'observed', source_name: 'Public site', source_reference: 'https://example.test' })
    assert.equal(calls[0].url, 'http://127.0.0.1:8000/investigations/12/entities/contact')
    assert.equal(calls[0].body.source_reference, 'https://example.test')
  }
})

test('missing contact provenance and unsupported types never reach backend', async () => {
  let called = false
  global.fetch = async () => { called = true; return ok({}) }
  await assert.rejects(addInvestigationEntity(12, { entity_type: 'PERSON', value: 'Jane Example' }), /provenance requires/)
  await assert.rejects(addInvestigationEntity(12, { entity_type: 'IP', value: '127.0.0.1' }), /Unsupported entity type/)
  assert.equal(called, false)
})

test('failed persistence is surfaced without a reload side effect', async () => {
  global.fetch = async () => ({ ok: false, status: 500, json: async () => ({ detail: 'write failed' }) })
  await assert.rejects(addInvestigationEntity(12, { entity_type: 'BUSINESS', value: 'KCL' }), /Persistence failure: write failed/)
})

test('image upload sends the selected file and optional provenance to the current case', async () => {
  let call
  global.fetch = async (url, init) => { call = { url, form: init.body }; return ok({ reused: false }) }
  const file = new File(['image'], 'evidence.png', { type: 'image/png' })
  await uploadInvestigationImage(12, { file, source_name: 'Public archive', source_reference: 'https://example.test/image', notes: 'Observed on profile' })
  assert.equal(call.url, 'http://127.0.0.1:8000/investigations/12/images')
  assert.equal(call.form.get('file').name, 'evidence.png')
  assert.equal(call.form.get('source_name'), 'Public archive')
  assert.equal(call.form.get('source_reference'), 'https://example.test/image')
  assert.equal(call.form.get('notes'), 'Observed on profile')
})
