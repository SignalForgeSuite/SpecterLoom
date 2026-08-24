const test = require('node:test')
const assert = require('node:assert/strict')
const { longitudeBounds, longitudeToWorld, nearestWrappedWorldX } = require('../.test-build/monitor/projection.js')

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
