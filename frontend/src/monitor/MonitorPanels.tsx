import { useState } from 'react'
import type { EventObservation, ObservationHandoffRequest } from '../core/contracts'
import { useMonitor } from './MonitorContext'
import { StatusChip } from './StatusChip'
import { sortedObservations } from './store'
import { filteredObservations } from './store'
import { formatLocalDateTime } from '../utils/dateTime'

export const layerGroups = [
  { name: 'HAZARDS', layers: [['weather', 'Weather'], ['wildfires', 'Wildfires'], ['earthquakes', 'Earthquakes']] },
  { name: 'INFRASTRUCTURE', layers: [['power', 'Power Outages'], ['roads', 'Roads'], ['communications', 'Communications']] },
  { name: 'MOBILITY', layers: [['aircraft', 'Aircraft'], ['ships', 'Ships']] },
  { name: 'SENSORS', layers: [['cameras', 'Traffic Cameras'], ['alpr', 'ALPR'], ['mesh', 'Mesh Nodes'], ['field', 'Field Sensors']] },
  { name: 'INTELLIGENCE', layers: [['safety', 'Public Safety'], ['osint', 'News / OSINT'], ['space', 'Satellite / Space Weather'], ['investigation', 'Investigation Entities']] },
] as const

export function HealthStrip({ userName, role }: { userName: string; role: string }) {
  const { state, refresh, refreshing } = useMonitor(); const health = state.feedHealthSummary
  const facts = [['SYSTEM STATE', <StatusChip state={state.systemState} />], ['SOURCE HEALTH', <StatusChip state={health.state} />], ['SOURCES', `${health.configuredSources} · ${health.healthy} HEALTHY · ${health.degraded} DEGRADED · ${health.offline} OFFLINE`], ['USER / ROLE', `${userName} · ${role}`], ['FEED CONTROL', <button className="feed-refresh" onClick={() => void refresh()} disabled={refreshing}>{refreshing ? 'REFRESHING…' : 'REFRESH FEED'}</button>]] as const
  return <><header className="monitor-health" aria-label="System and feed health">{facts.map(([label, value]) => <div key={label}><small>{label}</small><strong>{value}</strong></div>)}</header>{health.error && <p className="feed-error" role="status">USGS: {health.error}</p>}</>
}

export function LayerFilters() {
  const { state, dispatch } = useMonitor()
  const filters = [['source', 'SOURCE', ['ALL', 'usgs-earthquake']], ['confidence', 'CONFIDENCE', ['ALL', 'KNOWN', 'UNKNOWN']], ['freshness', 'FRESHNESS', ['ALL', 'LIVE', 'RECENT', 'STALE', 'UNKNOWN', 'OFFLINE_CACHE']], ['timeRange', 'TIME RANGE', ['1H', '6H', '24H', '7D']], ['minimumMagnitude', 'MINIMUM MAGNITUDE', ['ALL', '2.5', '4.0', '5.0']]] as const
  return <aside className="monitor-panel layer-panel" aria-labelledby="layers-title"><div className="monitor-panel-title"><span>CONTROL SURFACE</span><h2 id="layers-title">Layers + Filters</h2></div><div className="layer-scroll">{layerGroups.map((group) => <details key={group.name} open={group.name === 'HAZARDS'}><summary>{group.name}</summary>{group.layers.map(([id, label]) => { const operational = id === 'earthquakes'; return <div className="layer-row" key={id}><button type="button" role="switch" aria-checked={state.enabledLayers.has(id)} disabled={!operational} title={operational ? 'Toggle USGS earthquake observations' : 'No source configured'} onClick={() => dispatch({ type: 'TOGGLE_LAYER', id })}><i /></button><span>{label}<small>{operational ? `USGS · ${state.feedHealthSummary.state}` : 'NOT CONFIGURED'}</small></span></div>})}</details>)}<section className="monitor-filters"><h3>OBSERVATION FILTERS</h3>{filters.map(([key, label, options]) => <label key={key}>{label}<select value={state.filters[key]} onChange={(event) => dispatch({ type: 'SET_FILTER', key, value: event.target.value })}>{options.map((option) => <option key={option} value={option}>{key === 'source' && option === 'usgs-earthquake' ? 'USGS' : key === 'minimumMagnitude' && option !== 'ALL' ? `${option}+` : option}</option>)}</select></label>)}</section></div></aside>
}

function formatCoordinate(value: number | null) { return value === null ? 'UNKNOWN' : value.toFixed(6) }
function InspectorFacts({ observation }: { observation: EventObservation }) {
  const value = (key: string) => observation.properties[key] ?? 'UNKNOWN'
  const facts: Array<[string, unknown]> = [['EVENT TYPE', observation.event_type], ['MAGNITUDE', value('magnitude')], ['PLACE / TITLE', value('place') === 'UNKNOWN' ? observation.label : value('place')], ['LATITUDE', formatCoordinate(observation.latitude)], ['LONGITUDE', formatCoordinate(observation.longitude)], ['DEPTH', value('depth_km') === 'UNKNOWN' ? 'UNKNOWN' : `${value('depth_km')} km`], ['OCCURRED', formatLocalDateTime(observation.observed_at)], ['SOURCE UPDATED', observation.source_updated_at ? formatLocalDateTime(observation.source_updated_at) : 'UNKNOWN'], ['RETRIEVED', formatLocalDateTime(observation.retrieved_at)], ['SOURCE', 'USGS Earthquake Hazards Program'], ['USGS EVENT ID', observation.source_record_id], ['VERIFICATION', observation.verification_state], ['CONFIDENCE', observation.confidence === null ? 'UNKNOWN' : `${Math.round(observation.confidence * 100)}%`], ['STATUS', observation.status ?? 'UNKNOWN'], ['ALERT LEVEL', value('alert')], ['SIGNIFICANCE', value('significance')], ['TSUNAMI', value('tsunami') === 'UNKNOWN' ? 'UNKNOWN' : value('tsunami') ? 'YES' : 'NO'], ['FELT REPORTS', value('felt')], ['EVIDENCE HASH', observation.evidence_hash ?? 'UNKNOWN']]
  return <><dl className="inspector-facts">{facts.map(([label, item]) => <div key={label}><dt>{label}</dt><dd>{String(item)}</dd></div>)}</dl>{observation.source_reference && <a className="source-reference" href={observation.source_reference} target="_blank" rel="noopener noreferrer">OPEN OFFICIAL USGS EVENT PAGE ↗</a>}</>
}
export function MonitorInspector({ onHandoff }: { onHandoff?: (request: ObservationHandoffRequest) => void }) {
  const { selectedObservation, dispatch } = useMonitor()
  const actions: ObservationHandoffRequest['action'][] = ['SHOW_ON_MAP', 'SHOW_IN_GRAPH', 'ADD_TO_CASE', 'PIN_EVENT', 'CREATE_NOTE']
  return <aside className="monitor-panel monitor-inspector" aria-labelledby="inspector-title"><div className="monitor-panel-title"><span>SELECTION DETAIL</span><h2 id="inspector-title">Event / Entity Inspector</h2></div>{selectedObservation ? <div className="inspector-scroll"><div className="truth-chips"><StatusChip state={selectedObservation.freshness_state} /><StatusChip state={selectedObservation.verification_state} /></div><InspectorFacts observation={selectedObservation} /><div className="monitor-actions">{actions.map((action) => <button key={action} type="button" onClick={() => action === 'PIN_EVENT' ? dispatch({ type: 'TOGGLE_PIN', id: selectedObservation.id }) : onHandoff?.({ action, observation: selectedObservation })}>{action.replaceAll('_', ' ')}</button>)}</div></div> : <div className="monitor-empty"><b>NO EVENT SELECTED</b><span>Select an observation from the map or timeline.</span><div className="monitor-actions">{actions.map((action) => <button key={action} type="button" disabled title="No observation selected">{action.replaceAll('_', ' ')}<small>Disabled: No observation selected</small></button>)}</div></div>}</aside>
}

export function TimelinePanel() {
  const [tab, setTab] = useState<'TIMELINE' | 'ALERTS'>('TIMELINE'); const { state, dispatch } = useMonitor(); const visible = sortedObservations(filteredObservations(state))
  return <section className="monitor-panel timeline-panel" aria-labelledby="timeline-title"><header><div className="monitor-panel-title"><span>NORMALIZED OBSERVATION STREAM · {visible.length} SHOWN</span><h2 id="timeline-title">Earthquake Timeline</h2></div><div className="timeline-tabs" role="tablist">{(['TIMELINE', 'ALERTS'] as const).map((item) => <button role="tab" aria-selected={tab === item} key={item} onClick={() => setTab(item)}>{item}</button>)}</div></header><div className="timeline-body">{tab === 'ALERTS' ? <div className="monitor-empty"><b>NO ACTIVE ALERTS</b><span>No alert rules configured.</span></div> : visible.length === 0 ? <div className="monitor-empty"><b>NO EVENTS IN CURRENT TIME RANGE</b><span>Refresh USGS or adjust filters.</span></div> : <ol>{visible.map((item) => <li key={item.id}><button className={state.selectedObservationId === item.id ? 'selected' : ''} onClick={() => dispatch({ type: 'SELECT', id: item.id })}><time>{formatLocalDateTime(item.observed_at)}</time><strong><b>M {typeof item.properties.magnitude === 'number' ? item.properties.magnitude : '—'}</b> {typeof item.properties.place === 'string' ? item.properties.place : item.label}</strong><StatusChip state={item.freshness_state} /></button></li>)}</ol>}</div></section>
}
