import { useEffect, useState } from 'react'
import { Radar, RefreshCw, MapPin, ExternalLink, ShieldAlert } from 'lucide-react'
import { FaaOperationsPanel } from './FaaOperationsPanel'
import { getVigilanceSignals, type VigilanceResponse } from '../api'

const INITIAL = { lat: '32.82', lon: '-97.20', radius: '40' }

export function VigilanceWorkspace() {
  const [coords, setCoords] = useState(INITIAL)
  const [query, setQuery] = useState(INITIAL)
  const [result, setResult] = useState<VigilanceResponse | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    setLoading(true)
    setError('')
    getVigilanceSignals(Number(query.lat), Number(query.lon), Number(query.radius))
      .then(data => { if (live) { setResult(data); setSelected(null) } })
      .catch(e => { if (live) setError(e instanceof Error ? e.message : 'Signals unavailable') })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [query])
  const run = () => {
    if (![coords.lat, coords.lon, coords.radius].every(v => v.trim() && Number.isFinite(Number(v))) ||
      Math.abs(Number(coords.lat)) > 90 || Math.abs(Number(coords.lon)) > 180 ||
      Number(coords.radius) < 1 || Number(coords.radius) > 200) {
      setError('Enter valid latitude, longitude, and radius (1–200 km).')
      return
    }
    setQuery({ ...coords })
  }
  const event = selected === null ? null : result?.events[selected]
  return <section className="module-workspace vigilance-workspace">
    <FaaOperationsPanel />
    <header className="vigilance-header"><div><small>INTELLIGENCE ORCHESTRATION / READ-ONLY PILOT</small><h1><Radar size={23} /> Vigilance</h1><p>Explore existing, source-backed Monitor observations within a temporary geographic Watch Zone. This is not live alerting.</p></div><button onClick={run} disabled={loading}><RefreshCw size={15} /> {loading ? 'CHECKING…' : 'REFRESH ZONE'}</button></header>
    <form className="vigilance-zone" onSubmit={e => { e.preventDefault(); run() }}>
      <label>Latitude<input aria-label="Watch zone latitude" inputMode="decimal" value={coords.lat} onChange={e => setCoords(c => ({ ...c, lat: e.target.value }))}/></label>
      <label>Longitude<input aria-label="Watch zone longitude" inputMode="decimal" value={coords.lon} onChange={e => setCoords(c => ({ ...c, lon: e.target.value }))}/></label>
      <label>Radius (km)<input aria-label="Watch zone radius in kilometers" inputMode="decimal" value={coords.radius} onChange={e => setCoords(c => ({ ...c, radius: e.target.value }))}/></label>
      <button type="submit" disabled={loading}><MapPin size={14} /> APPLY ZONE</button>
    </form>
    <p className="vigilance-notice"><ShieldAlert size={15}/> Watch Zones are session-only in this first slice. No saved locations, notifications, or new source refreshes. Observations can be stale or incomplete.</p>
    {error && <p role="alert" className="vigilance-error">{error}</p>}
    {result && <p className="vigilance-meta">{result.events.length} grouped items from {result.scanned} inspected cached records · Checked {new Date(result.retrieved_at).toLocaleString()}{result.truncated ? ' · Results may be incomplete' : ''}</p>}
    <div className="vigilance-grid">
      <div className="vigilance-events">
        {result && !result.events.length && <div className="vigilance-card">No matching geolocated observations in this zone and date window. This does not mean there are no hazards.</div>}
        {result?.events.map((entry, index) => <button type="button" className={'vigilance-card' + (selected === index ? ' active' : '')} key={entry.date + ':' + entry.event_type + ':' + index} onClick={() => setSelected(index)}>
          <small>{entry.event_type} · {entry.date} · {entry.nearest_km.toFixed(1)} km nearest</small>
          <strong>{entry.observations[0]?.label ?? 'Source observation'}</strong>
          <span>{entry.observation_ids.length} observation(s) · {entry.sources.join(', ')}</span>
          <em>Open evidence brief</em>
        </button>)}
      </div>
      <aside className="vigilance-detail">
        {event ? <><small>DETERMINISTIC SIGNAL BRIEF</small><h2>{event.event_type}</h2><p>{event.grouping_disclaimer}</p><h3>Source-reported observations</h3>
          {event.observations.map(item => <article key={item.id}><strong>{item.label}</strong><p>{item.source_id} · {item.verification_state} · {item.freshness_state}</p><p>Observed {new Date(item.observed_at).toLocaleString()} · Retrieved {new Date(item.retrieved_at).toLocaleString()}</p>{item.source_reference && /^https:\/\//i.test(item.source_reference) && <a href={item.source_reference} target="_blank" rel="noopener noreferrer">OPEN OFFICIAL SOURCE <ExternalLink size={12}/></a>}</article>)}
          <h3>What remains unknown</h3>{event.signal_brief.unknown.map(u => <p key={u}>{u}</p>)}
          <h3>Suggested verification</h3>{event.signal_brief.suggested_checks.map(u => <p key={u}>{u}</p>)}
          <p><small>Linked observation IDs: {event.observation_ids.join(', ')}</small></p>
        </> : <><small>SELECT A SIGNAL</small><h2>Evidence before inference</h2><p>Select a nearby observation to inspect original sources, freshness, verification and the deterministic briefing checklist.</p></>}
      </aside>
    </div>
  </section>
}
