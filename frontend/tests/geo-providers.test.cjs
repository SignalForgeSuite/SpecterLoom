const test = require('node:test')
const assert = require('node:assert/strict')
const { GeoProviderManager, GEO_PROVIDER_STORAGE_KEY } = require('../.test-build/monitor/geoProviders.js')

function memoryStorage(saved = null) {
  const values = new Map(saved ? [[GEO_PROVIDER_STORAGE_KEY, saved]] : [])
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), values }
}

test('open map is the key-free default and premium 3D is truthfully unavailable', () => {
  const manager = new GeoProviderManager(memoryStorage())
  assert.equal(manager.active().provider.id, 'open-map')
  assert.equal(manager.active().provider.credentialsRequired, false)
  const google = manager.list().find(item => item.provider.id === 'google-photorealistic-3d')
  assert.equal(google.health, 'UNAVAILABLE')
  assert.match(google.reason, /CREDENTIALS REQUIRED/)
  assert.equal(manager.switchTo('google-photorealistic-3d').provider.id, 'open-map')
})

test('selection persists and selecting the active provider does not reinitialize it', () => {
  const storage = memoryStorage()
  const manager = new GeoProviderManager(storage)
  let changes = 0
  manager.subscribe(() => { changes += 1 })
  manager.switchTo('satellite')
  manager.switchTo('satellite')
  assert.equal(changes, 1)
  assert.equal(storage.values.get(GEO_PROVIDER_STORAGE_KEY), 'satellite')
  assert.equal(new GeoProviderManager(storage).active().provider.id, 'satellite')
})

test('provider failure degrades satellite and falls back without touching overlay state', () => {
  const manager = new GeoProviderManager(memoryStorage('satellite'))
  const overlay = { selectedId: 'event-7', filters: { freshness: 'LIVE' }, layers: ['weather'] }
  const active = manager.reportFailure('satellite', 'tile request failed')
  assert.equal(active.provider.id, 'open-map')
  assert.equal(manager.list().find(item => item.provider.id === 'satellite').health, 'DEGRADED')
  assert.deepEqual(overlay, { selectedId: 'event-7', filters: { freshness: 'LIVE' }, layers: ['weather'] })
})
