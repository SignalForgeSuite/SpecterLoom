const test = require('node:test')
const assert = require('node:assert/strict')
const { openHandoffInvestigation } = require('../.test-build/monitor/handoff.js')

test('handoff navigation uses the investigation id returned by persistence', () => {
  const opened = []
  openHandoffInvestigation({ investigation: { id: 47 } }, (id) => opened.push(id))
  assert.deepEqual(opened, [47])
})
