import { useState } from 'react'
import type { EventObservation, ObservationHandoffRequest } from '../core/contracts'
import { useMonitor } from './MonitorContext'
import { StatusChip } from './StatusChip'
import { sortedObservations } from './store'

export const layerGroups = [
  { name: 'HAZARDS', layers: [['weather', 'Weather'], ['wildfires', 'Wildfires'], ['earthquakes', 'Earthquakes']] },
  { name: 'INFRASTRUCTURE', layers: [['power', 'Power Outages'], ['roads', 'Roads'], ['communications', 'Communications']] },
  { name: 'MOBILITY', layers: [['aircraft', 'Aircraft'], ['ships', 'Ships']] },
  { name: 'SENSORS', layers: [['cameras', 'Traffic Cameras'], ['alpr', 'ALPR'], ['mesh', 'Mesh Nodes'], ['field', 'Field Sensors']] },
  { name: 'INTELLIGENCE', layers: [['safety', 'Public Safety'], ['osint', 'News / OSINT'], ['space', 'Satellite / Space Weather'], ['investigation', 'Investigation Entities']] },
] as const

export function HealthStrip({ userName, role }: { userName: string; role: string }) {
  const { state } = useMonitor()
  const facts = [['SYSTEM STATE', <StatusChip state={state.systemState} />], ['FEED STATE', <StatusChip state="NO_SOURCES" label="NO SOURCES" />], ['CACHE STATE', 'LOCAL READY'], ['USER / ROLE', `${userName} · ${role}`], ['CURRENT MODULE', 'GLOBAL / FIELD MONITOR']] as const
  return <header className="monitor-health" aria-label="System and feed health">{facts.map(([label, value]) => <div key={label}><small>{label}</small><strong>{value}</strong></div>)}</header>
}

export function LayerFilters() {
  const { state, dispatch } = useMonitor()
  const filters = [['region', 'REGION', ['ALL']], ['source', 'SOURCE', ['ALL']], ['confidence', 'CONFIDENCE', ['ALL', 'KNOWN', 'UNKNOWN']], ['freshness', 'FRESHNESS', ['ALL', 'LIVE', 'RECENT', 'STALE', 'UNKNOWN', 'OFFLINE_CACHE']], ['timeRange', 'TIME RANGE', ['1H', '6H', '24H', '7D']]] as const
  return <aside className="monitor-panel layer-panel" aria-labelledby="layers-title"><div className="monitor-panel-title"><span>CONTROL SURFACE</span><h2 id="layers-title">Layers + Filters</h2></div><div className="layer-scroll">{layerGroups.map((group) => <details key={group.name} open><summary>{group.name}</summary>{group.layers.map(([id, label]) => <div className="layer-row" key={id}><button type="button" role="switch" aria-checked={state.enabledLayers.has(id)} disabled title="No source configured" onClick={() => dispatch({ type: 'TOGGLE_LAYER', id })}><i /></button><span>{label}<small>NOT CONFIGURED</small></span></div>)}</details>)}<section className="monitor-filters"><h3>OBSERVATION FILTERS</h3>{filters.map(([key, label, options]) => <label key={key}>{label}<select value={state.filters[key]} onChange={(event) => dispatch({ type: 'SET_FILTER', key, value: event.target.value })}>{options.map((option) => <option key={option}>{option}</option>)}</select></label>)}</section></div></aside>
}

function formatCoordinate(value: number | null) { return value === null ? 'UNKNOWN' : value.toFixed(6) }
function InspectorFacts({ observation }: { observation: EventObservation }) {
  const facts = [['EVENT TYPE', observation.event_type], ['LABEL', observation.label], ['STATUS', observation.status ?? 'UNKNOWN'], ['SEVERITY', observation.severity ?? 'UNKNOWN'], ['LATITUDE', formatCoordinate(observation.latitude)], ['LONGITUDE', formatCoordinate(observation.longitude)], ['REGION', typeof observation.properties.region === 'string' ? observation.properties.region : 'UNKNOWN'], ['OBSERVED', observation.observed_at], ['SOURCE UPDATED', observation.source_updated_at ?? 'UNKNOWN'], ['RETRIEVED', observation.retrieved_at], ['SOURCE', observation.source_id], ['SOURCE RECORD ID', observation.source_record_id], ['CONFIDENCE', observation.confidence === null ? 'UNKNOWN' : `${Math.round(observation.confidence * 100)}%`], ['SOURCE REFERENCE', observation.source_reference ?? 'UNKNOWN'], ['EVIDENCE HASH', observation.evidence_hash ?? 'UNKNOWN']]
  return <dl className="inspector-facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
}
export function MonitorInspector({ onHandoff }: { onHandoff?: (request: ObservationHandoffRequest) => void }) {
  const { selectedObservation, dispatch } = useMonitor()
  const actions: ObservationHandoffRequest['action'][] = ['SHOW_ON_MAP', 'SHOW_IN_GRAPH', 'ADD_TO_CASE', 'PIN_EVENT', 'CREATE_NOTE']
  return <aside className="monitor-panel monitor-inspector" aria-labelledby="inspector-title"><div className="monitor-panel-title"><span>SELECTION DETAIL</span><h2 id="inspector-title">Event / Entity Inspector</h2></div>{selectedObservation ? <div className="inspector-scroll"><div className="truth-chips"><StatusChip state={selectedObservation.freshness_state} /><StatusChip state={selectedObservation.verification_state} /></div><InspectorFacts observation={selectedObservation} /><div className="monitor-actions">{actions.map((action) => <button key={action} type="button" onClick={() => action === 'PIN_EVENT' ? dispatch({ type: 'TOGGLE_PIN', id: selectedObservation.id }) : onHandoff?.({ action, observation: selectedObservation })}>{action.replaceAll('_', ' ')}</button>)}</div></div> : <div className="monitor-empty"><b>NO EVENT SELECTED</b><span>Select an observation from the map or timeline.</span><div className="monitor-actions">{actions.map((action) => <button key={action} type="button" disabled title="No observation selected">{action.replaceAll('_', ' ')}<small>Disabled: No observation selected</small></button>)}</div></div>}</aside>
}

export function TimelinePanel() {
  const [tab, setTab] = useState<'TIMELINE' | 'ALERTS'>('TIMELINE'); const { state, dispatch } = useMonitor()
  return <section className="monitor-panel timeline-panel" aria-labelledby="timeline-title"><header><div className="monitor-panel-title"><span>NORMALIZED OBSERVATION STREAM</span><h2 id="timeline-title">Timeline / Alert Stream</h2></div><div className="timeline-tabs" role="tablist">{(['TIMELINE', 'ALERTS'] as const).map((item) => <button role="tab" aria-selected={tab === item} key={item} onClick={() => setTab(item)}>{item}</button>)}</div></header><div className="timeline-body">{tab === 'ALERTS' ? <div className="monitor-empty"><b>NO ACTIVE ALERTS</b><span>No alert rules configured.</span></div> : state.observations.length === 0 ? <div className="monitor-empty"><b>NO EVENTS IN CURRENT TIME RANGE</b><span>No live sources configured.</span></div> : <ol>{sortedObservations(state.observations).map((item) => <li key={item.id}><button onClick={() => dispatch({ type: 'SELECT', id: item.id })}><time>{item.observed_at}</time><strong>{item.label}</strong><StatusChip state={item.freshness_state} /></button></li>)}</ol>}</div></section>
}
