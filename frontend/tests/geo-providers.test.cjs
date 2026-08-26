const test = require('node:test')
const assert = require('node:assert/strict')
const { GEO_PROVIDER_FAILURE_THRESHOLD, GEO_PROVIDER_STORAGE_KEY, GeoProviderManager, geoTileUrl } = require('../.test-build/monitor/geoProviders.js')

function storage(initial = {}) {
  const values = new Map(Object.entries(initial))
  return {
    get length() { return values.size },
    clear: () => values.clear(),
    getItem: key => values.get(key) ?? null,
    key: index => [...values.keys()][index] ?? null,
    removeItem: key => values.delete(key),
    setItem: (key, value) => values.set(key, value),
  }
}

test('Open Map is the key-free default and provider choices persist', () => {
  const localStorage = storage()
  const manager = new GeoProviderManager(localStorage)
  assert.equal(manager.getActiveProvider().id, 'open-map')
  assert.match(geoTileUrl(manager.getActiveProvider(), 3, 2, 1), /\/3\/2\/1\.png$/)
  assert.equal(manager.selectProvider('satellite'), true)
  assert.equal(localStorage.getItem(GEO_PROVIDER_STORAGE_KEY), 'satellite')
  assert.equal(new GeoProviderManager(localStorage).getActiveProvider().id, 'satellite')
})

test('repeated satellite tile failures degrade it and fall back to Open Map', () => {
  const manager = new GeoProviderManager(storage())
  manager.selectProvider('satellite')
  for (let index = 0; index < GEO_PROVIDER_FAILURE_THRESHOLD; index += 1) manager.reportTileFailure('satellite')
  const status = manager.getStatus()
  assert.equal(status.activeProviderId, 'open-map')
  assert.equal(status.degradedProviderId, 'satellite')
  assert.match(status.message, /Fell back to Open Map/)
})

test('premium 3D remains truthfully unavailable and subscriptions clean up', () => {
  const manager = new GeoProviderManager(storage())
  let updates = 0
  const unsubscribe = manager.subscribe(() => { updates += 1 })
  assert.equal(manager.selectProvider('google-photorealistic-3d'), false)
  assert.equal(manager.getActiveProvider().id, 'open-map')
  manager.selectProvider('satellite')
  unsubscribe()
  manager.selectProvider('open-map')
  assert.equal(updates, 1)
  const premium = manager.getProviders().find(provider => provider.id === 'google-photorealistic-3d')
  assert.equal(premium.available, false)
  assert.match(premium.unavailableReason, /Credentials, billing, and a compatible 3D renderer/)
})
