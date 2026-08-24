const test = require('node:test')
const assert = require('node:assert/strict')
const { EARTH_CAMERA_LATITUDE_LIMIT, geographicToCartesian, longitudeBounds, longitudeToWorld, nearestWrappedWorldX, uprightEarthCameraDirection } = require('../.test-build/monitor/projection.js')

test('antimeridian observations fit the short longitude arc', () => {
  const bounds = longitudeBounds([179, -179, 178])
  assert.equal(bounds.center, 179.5)
  assert.equal(bounds.span, 3)
})

test('ordinary observations retain their geographic center and span', () => {
  assert.deepEqual(longitudeBounds([-120, -80]), { center: -100, span: 40 })
})

test('marker projection uses the world copy nearest a panned antimeridian view', () => {
  const worldSize = 1024
  const centerX = longitudeToWorld(179, worldSize)
  const markerX = nearestWrappedWorldX(-179, centerX, worldSize)
  assert.ok(Math.abs(markerX - centerX) < 6)
})

test('globe projection preserves known California and Japan hemispheres', () => {
  const california = geographicToCartesian(-119.4, 36.8, 100)
  const japan = geographicToCartesian(138.2, 36.2, 100)
  assert.ok(california.y > 0 && california.z > 0, 'California is north and on the renderer west hemisphere')
  assert.ok(japan.y > 0 && japan.z < 0, 'Japan is north and on the renderer east hemisphere')
  assert.ok(Math.abs(Math.hypot(california.x, california.y, california.z) - 100) < 1e-9)
  assert.ok(Math.abs(Math.hypot(japan.x, japan.y, japan.z) - 100) < 1e-9)
})

test('Earth camera normalization preserves world-up and clamps pole crossing', () => {
  const direction = uprightEarthCameraDirection({ x: 0, y: 100, z: 0 })
  assert.ok(direction.z > 0, 'polar input receives a deterministic upright longitude')
  assert.ok(Math.asin(direction.y) * 180 / Math.PI <= EARTH_CAMERA_LATITUDE_LIMIT + 1e-9)
  assert.ok(Math.abs(Math.hypot(direction.x, direction.y, direction.z) - 1) < 1e-9)
})

test('Earth fit and selected-focus directions remain upright without changing longitude', () => {
  const event = geographicToCartesian(-119.4, 88, 100)
  const direction = uprightEarthCameraDirection(event)
  assert.ok(Math.asin(direction.y) * 180 / Math.PI <= EARTH_CAMERA_LATITUDE_LIMIT + 1e-9)
  assert.equal(Math.sign(direction.z), Math.sign(event.z))
})
