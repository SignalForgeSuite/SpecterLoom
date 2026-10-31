import { useEffect } from 'react'
import { NewsCoveragePanel } from './NewsCoveragePanel'
import type { EventObservation } from '../core/contracts'
import { formatLocalDateTime } from '../utils/dateTime'

function display(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'UNKNOWN'
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value)
  return 'SOURCE DATA AVAILABLE IN EVIDENCE RECORD'
}

export function EventSignalBrief({ observation, onClose, onAddToCase, onOpenNewsroom }: {
  observation: EventObservation
  onClose: () => void
  onAddToCase: (observation: EventObservation) => void
  onOpenNewsroom?: () => void
}) {
  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [onClose])
  const p = observation.properties
  const isWeather = observation.event_type === 'WEATHER_ALERT'
  const hasLocation = observation.latitude !== null && observation.longitude !== null
  const sourceLink = observation.source_reference || observation.raw_evidence_ref
  const eventDetail = isWeather ? display(p.description || p.headline || observation.label) : display(p.description || p.place || observation.label)
  const expiry = isWeather ? p.expires_at : null
  const newsLocation = typeof p.area_desc === 'string'
    ? p.area_desc.split(';')[0].trim().slice(0,100)
    : typeof p.place === 'string' ? p.place.slice(0,100) : ''
  const cacheWarning = observation.cache_state === 'AVAILABLE' || observation.freshness_state === 'OFFLINE_CACHE'
  return <div className="event-brief-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <section className="event-brief-dialog" role="dialog" aria-modal="true" aria-labelledby="event-brief-title" aria-describedby="event-brief-description">
      <header className="event-brief-header">
        <div><small>EVENT TIMELINE / SOURCE-BACKED SIGNAL BRIEF</small><h2 id="event-brief-title">{observation.label}</h2><p id="event-brief-description">A single source-reported observation, not an independently verified threat assessment.</p></div>
        <button type="button" className="event-brief-close" onClick={onClose} aria-label="Close event signal brief">✕</button>
      </header>
      <div className="event-brief-truth" role="status" aria-label="Evidence classification, read-only">
        <span>{observation.verification_state.replaceAll('_', ' ')}</span>
        <span>{observation.freshness_state.replaceAll('_', ' ')}</span>
        <span>{observation.cache_state === 'AVAILABLE' ? 'CACHED' : observation.cache_state}</span>
        {observation.severity && <span>SEVERITY · {observation.severity}</span>}
      </div>
      <p className="event-brief-status-note">READ-ONLY EVIDENCE LABELS · Open Source and Add to Investigation are the available actions.</p>
      {cacheWarning && <p className="event-brief-warning">Showing a cached record. Conditions may have changed since the last successful source update.</p>}
      <div className="event-brief-sections">
        <section><h3>WHAT HAPPENED</h3><p>{eventDetail}</p>{observation.status && <p><strong>Reported status:</strong> {observation.status}</p>}</section>
        <section><h3>WHEN WAS IT REPORTED?</h3><dl><div><dt>SOURCE EVENT TIME</dt><dd>{formatLocalDateTime(observation.observed_at)}</dd></div><div><dt>RETRIEVED</dt><dd>{formatLocalDateTime(observation.retrieved_at)}</dd></div>{expiry != null && <div><dt>SOURCE EXPIRATION</dt><dd>{display(expiry)}</dd></div>}</dl></section>
        <section><h3>WHERE?</h3><p>{hasLocation ? `${observation.latitude!.toFixed(5)}, ${observation.longitude!.toFixed(5)}` : 'Location coordinates unavailable. Do not infer an exact location.'}</p>{isWeather && p.area_desc != null && <p><strong>Source area:</strong> {display(p.area_desc)}</p>}</section>
        <section><h3>WHAT NEEDS VERIFICATION?</h3><p>{observation.verification_state === 'VERIFIED' ? 'This record is marked verified in the current evidence model. Review the underlying source for operational decisions.' : 'This is source-reported information. Independent corroboration, current status and geographic impact have not been established by this brief.'}</p><p><strong>Source health when cached:</strong> {observation.source_health_at_cache.replaceAll('_', ' ')}</p></section>
      </div>
      {onOpenNewsroom && <div className="event-brief-newsroom-link"><div><strong>GLOBAL NEWSROOM / VIDEO</strong><p>Explore official broadcaster live pages and watch verified embeddable YouTube video. An event-specific live stream is not guaranteed.</p></div><button type="button" onClick={onOpenNewsroom}>OPEN NEWSROOM ↗</button></div>}
      <div className="event-brief-news"><NewsCoveragePanel initialLocation={newsLocation} initialTopic={isWeather ? 'severe weather' : observation.event_type.replaceAll('_', ' ').toLowerCase()} /></div>
      <footer className="event-brief-footer">
        <div className="event-brief-source"><b>PROVENANCE</b><span>{observation.source_id} · {observation.source_record_id}</span></div>
        {sourceLink && /^https:\/\//i.test(sourceLink) && <a href={sourceLink} target="_blank" rel="noopener noreferrer">OPEN SOURCE ↗</a>}
        <button type="button" className="event-brief-preserve" onClick={() => onAddToCase(observation)}>ADD TO INVESTIGATION →</button>
      </footer>
    </section>
  </div>
}
