const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { RenderGovernor } = require('../.test-build/monitor/renderGovernor.js')
const { allocateOverlays, horizonVisible, levelOfDetail } = require('../.test-build/monitor/overlayAllocation.js')

function scheduler() {
  let next = 0; const pending = new Map()
  return { request(callback) { pending.set(++next, callback); return next }, cancel(id) { pending.delete(id) }, flush(time = 1) { const jobs = [...pending.values()]; pending.clear(); jobs.forEach(job => job(time)) }, get size() { return pending.size } }
}

test('discrete changes render once while holds render continuously and stop on release', () => {
  const frames = scheduler(); const governor = new RenderGovernor(frames); let renders = 0
  governor.subscribe(() => { renders += 1 }); governor.requestFrame('selection'); frames.flush(); assert.equal(renders, 1); assert.equal(frames.size, 0)
  const release = governor.acquireRenderHold('camera'); frames.flush(); assert.equal(renders, 2); assert.equal(frames.size, 1); release(); frames.flush(); assert.equal(renders, 3); assert.equal(frames.size, 0); governor.dispose()
})

test('hidden tabs cancel work and resume with one frame', () => {
  const frames = scheduler(); const governor = new RenderGovernor(frames); let renders = 0; governor.subscribe(() => { renders += 1 })
  governor.requestFrame('source-update'); governor.setHidden(true); frames.flush(); assert.equal(renders, 0); governor.setHidden(false); frames.flush(); assert.equal(renders, 1)
})

test('effect cleanup resets the governor for a StrictMode setup-cleanup-setup cycle', () => {
  const frames = scheduler(); const governor = new RenderGovernor(frames); let staleRenders = 0; let resumedRenders = 0
  governor.subscribe(() => { staleRenders += 1 }); governor.requestFrame('source-update'); governor.setHidden(true); governor.acquireRenderHold('camera')
  governor.reset()
  assert.equal(frames.size, 0); assert.equal(governor.continuous, false); assert.equal(governor.isHidden, false)
  governor.subscribe(() => { resumedRenders += 1 }); const release = governor.acquireRenderHold('camera'); governor.requestFrame('selection'); frames.flush()
  assert.equal(staleRenders, 0); assert.equal(resumedRenders, 1); assert.equal(frames.size, 1)
  release(); frames.flush(); assert.equal(resumedRenders, 2); assert.equal(frames.size, 0)
})

test('permanent disposal remains terminal after reusable cleanup', () => {
  const governor = new RenderGovernor(scheduler()); governor.reset(); governor.dispose()
  assert.throws(() => governor.requestFrame('selection'), /RenderGovernor has been disposed/)
  assert.throws(() => governor.subscribe(() => {}), /RenderGovernor has been disposed/)
  assert.throws(() => governor.acquireRenderHold('camera'), /RenderGovernor has been disposed/)
})

test('MonitorMap effect cleanup resets rather than terminally disposing its governor', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/monitor/MonitorMap.tsx'), 'utf8')
  const visibilityEffect = source.match(/useEffect\(\(\) => \{ const visibility[\s\S]*?\}, \[governor\]\)/)?.[0]
  assert.ok(visibilityEffect, 'MonitorMap visibility effect must remain identifiable')
  assert.match(visibilityEffect, /governor\.reset\(\)/)
  assert.doesNotMatch(visibilityEffect, /governor\.dispose\(\)/)
})

test('overlay allocation enforces budgets, viewport and priority without starving selection', () => {
  const overlay = (id, x, priority = 'NORMAL', selected = false) => ({ id, x, y: 20, width: 20, height: 10, kind: 'label', label: id, priority, selected })
  const allocated = allocateOverlays([overlay('normal', 20), overlay('selected', 20, 'SELECTED_TRACKED', true), overlay('offscreen', 500)], { width: 100, height: 100 }, { label: 1, 'hover-label': 1, card: 1, thumbnail: 1, callout: 1 })
  assert.deepEqual(allocated.map(item => item.id), ['selected'])
})

test('globe horizon and shared LOD rules are deterministic', () => {
  assert.equal(horizonVisible({ x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: 5 }), true)
  assert.equal(horizonVisible({ x: 0, y: 0, z: -1 }, { x: 0, y: 0, z: 5 }), false)
  assert.deepEqual([levelOfDetail(.1), levelOfDetail(.5), levelOfDetail(1), levelOfDetail(.1, true)], ['GLOBAL', 'REGIONAL', 'LOCAL', 'SELECTED'])
})
