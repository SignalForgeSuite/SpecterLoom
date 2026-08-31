const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')

const path = require('node:path')
const context = fs.readFileSync(path.join(__dirname, '../src/monitor/MonitorContext.tsx'), 'utf8')
const map = fs.readFileSync(path.join(__dirname, '../src/monitor/MonitorMap.tsx'), 'utf8')

test('aircraft animation owns one stable effect and visibility listener', () => {
  const animation = context.slice(context.indexOf('let frame:'), context.indexOf('const refresh ='))
  assert.match(animation, /\}, \[\]\)/)
  assert.equal((animation.match(/addEventListener\('visibilitychange'/g) || []).length, 1)
  assert.match(animation, /needsAnimation\(\)/)
  assert.match(animation, /document\.hidden/)
})

test('aircraft polling owns one sequential timer and isolates failures', () => {
  const polling = context.slice(context.indexOf('const poll = async'), context.indexOf('let frame:'))
  assert.equal((polling.match(/setTimeout\(poll/g) || []).length, 1)
  assert.match(polling, /validMobilityFixes/)
  assert.match(polling, /catch \(error\)/)
})

test('selection routing uses explicit item metadata, never punctuation', () => {
  assert.match(map, /selectionTarget\(item\)/)
  assert.doesNotMatch(map, /id\.includes\(['"]:/)
})
