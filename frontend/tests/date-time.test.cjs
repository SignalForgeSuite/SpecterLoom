const test = require('node:test')
const assert = require('node:assert/strict')
const { formatLocalDateTime, normalizeCanonicalTimestamp } = require('../.test-build/utils/dateTime.js')

test('timezone-less canonical timestamps are safely interpreted as UTC', () => {
  assert.equal(normalizeCanonicalTimestamp('2026-08-12T12:22:00'), '2026-08-12T12:22:00Z')
  assert.equal(normalizeCanonicalTimestamp('2026-08-12 12:22:00.123456'), '2026-08-12T12:22:00.123456Z')
})

test('Z and offset-aware timestamps are not shifted or annotated twice', () => {
  assert.equal(normalizeCanonicalTimestamp('2026-08-12T12:22:00Z'), '2026-08-12T12:22:00Z')
  assert.equal(normalizeCanonicalTimestamp('2026-08-12T08:22:00-04:00'), '2026-08-12T08:22:00-04:00')
})

test('local display uses browser timezone and correct AM/PM', () => {
  const previousTimezone = process.env.TZ
  process.env.TZ = 'America/New_York'
  try {
    assert.equal(formatLocalDateTime('2026-08-12T12:22:00Z', 'en-US'), '8/12/2026, 8:22 AM')
    assert.equal(formatLocalDateTime('2026-08-12T20:22:00+08:00', 'en-US'), '8/12/2026, 8:22 AM')
    assert.equal(formatLocalDateTime('2026-08-13T00:22:00Z', 'en-US'), '8/12/2026, 8:22 PM')
  } finally {
    process.env.TZ = previousTimezone
  }
})

test('invalid backend values remain visible instead of becoming Invalid Date', () => {
  assert.equal(formatLocalDateTime('unknown timestamp', 'en-US'), 'unknown timestamp')
})
