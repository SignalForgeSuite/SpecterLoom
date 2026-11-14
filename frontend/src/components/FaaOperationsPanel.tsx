import { useEffect, useState } from 'react'
import { Activity, ExternalLink, RefreshCw, Plane } from 'lucide-react'
import { getFaaAirportEvents, type FaaEventsResponse } from '../api'

const DEFAULT_AIRPORTS = 'DFW,DAL,AUS'

export function FaaOperationsPanel() {
  const [codes, setCodes] = useState(DEFAULT_AIRPORTS)
  const [active, setActive] = useState(DEFAULT_AIRPORTS)
  const [snapshot, setSnapshot] = useState<FaaEventsResponse | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let live = true
    setBusy(true)
    setError('')
    getFaaAirportEvents(active).then(data => { if (live) setSnapshot(data) })
      .catch(e => { if (live) { setError(e instanceof Error ? e.message : 'FAA status unavailable'); setSnapshot(null) } })
      .finally(() => { if (live) setBusy(false) })
    return () => { live = false }
  }, [active, revision])

  const apply = () => {
    const requested = codes.split(',').map(value => value.trim().toUpperCase()).filter(Boolean)
    if (requested.length > 12 || requested.some(value => !/^[A-Z0-9]{3,4}$/.test(value))) {
      setError('Enter up to 12 valid comma-separated airport codes.')
      return
    }
    setActive(requested.join(','))
    setRevision(n => n + 1)
  }

  return <section className="vigilance-faa" aria-label="FAA National Airspace airport operations">
    <div className="vigilance-faa-head"><div><small>FLIGHT INTELLIGENCE / OFFICIAL AIRPORT OPERATIONS</small>
      <h2><Plane size={19} /> FAA National Airspace Status</h2>
      <p>Current public airport advisories, not individual airline flight tracking or proof of incident cause.</p></div>
      <a href="https://nasstatus.faa.gov/" rel="noopener noreferrer" target="_blank">FAA STATUS <ExternalLink size={13}/></a>
    </div>
    <form className="vigilance-faa-form" onSubmit={e => { e.preventDefault(); apply() }}>
      <label>Airport codes<input value={codes} onChange={e => setCodes(e.target.value)} aria-label="FAA airport codes" placeholder="DFW,DAL,AUS"/></label>
      <button disabled={busy} type="submit"><RefreshCw size={14}/>{busy ? ' CHECKING' : ' CHECK FAA'}</button>
    </form>
    {error && <p role="alert" className="vigilance-error">{error}</p>}
    {snapshot && <>
      <p className="vigilance-meta"><Activity size={14}/> Source: {snapshot.provider} · Status: <strong>{snapshot.status}</strong> · Checked {new Date(snapshot.checked_at).toLocaleString()} · {snapshot.all_airport_event_count} events across FAA snapshot</p>
      {snapshot.status !== 'OK' && <p role="alert" className="vigilance-error">FAA unavailable or cached data stale. Last success: {snapshot.last_success_at ? new Date(snapshot.last_success_at).toLocaleString() : 'none'}. Verify directly with FAA.</p>}
      {snapshot.events.length === 0 && <p className="vigilance-notice">No notices returned for the selected airports. This does NOT confirm normal operation or that flights are on time.</p>}
      <div className="vigilance-faa-events">{snapshot.events.map((item, i) => <article className="vigilance-card" key={item.event_id || item.airport + ':' + item.event_type + ':' + i}>
        <small>{item.airport} · {item.event_type.replaceAll('_', ' ')}</small>
        <strong>{item.reason || 'FAA operational notice'}</strong>
        <span>{item.start_time ? 'From ' + new Date(item.start_time).toLocaleString() : 'Start unspecified'}{item.end_time ? ' · Until ' + new Date(item.end_time).toLocaleString() : ''}</span>
        <a href={item.source_url} target="_blank" rel="noopener noreferrer">Official FAA event source <ExternalLink size={12}/></a>
      </article>)}</div>
      <p className="vigilance-notice">{snapshot.disclaimer}</p>
    </>}
  </section>
}
