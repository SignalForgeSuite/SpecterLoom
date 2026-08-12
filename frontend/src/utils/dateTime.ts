const EXPLICIT_TIME_ZONE = /(?:Z|[+-]\d{2}:?\d{2})$/i
const ISO_WITHOUT_TIME_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?$/

/**
 * Treat timezone-less ISO datetimes from SQLite as canonical UTC. Explicit Z
 * and offset-aware values are passed through so the browser converts them once.
 */
export function normalizeCanonicalTimestamp(timestamp: string): string {
  const normalizedSeparator = timestamp.trim().replace(' ', 'T')
  if (EXPLICIT_TIME_ZONE.test(normalizedSeparator)) return normalizedSeparator
  return ISO_WITHOUT_TIME_ZONE.test(normalizedSeparator) ? `${normalizedSeparator}Z` : normalizedSeparator
}

export function formatLocalDateTime(timestamp: string, locale?: string): string {
  const date = new Date(normalizeCanonicalTimestamp(timestamp))
  if (Number.isNaN(date.getTime())) return timestamp

  return date.toLocaleString(locale, {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
}
