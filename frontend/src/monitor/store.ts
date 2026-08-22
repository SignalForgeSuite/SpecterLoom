import type { EventObservation, FeedHealthState, FreshnessState, SystemState } from '../core/contracts'

export type MonitorTimeRange = '1H' | '6H' | '24H' | '7D'
export interface MonitorFilters { region: string; source: string; confidence: 'ALL' | 'KNOWN' | 'UNKNOWN'; freshness: 'ALL' | FreshnessState; timeRange: MonitorTimeRange; minimumMagnitude: 'ALL' | '2.5' | '4.0' | '5.0' }
export interface MonitorState {
  observations: EventObservation[]
  selectedObservationId: string | null
  enabledLayers: ReadonlySet<string>
  filters: MonitorFilters
  pinnedObservations: ReadonlySet<string>
  feedHealthSummary: { configuredSources: number; state: FeedHealthState; healthy: number; degraded: number; offline: number; error: string | null }
  systemState: SystemState
}
export type MonitorAction =
  | { type: 'SET_FILTER'; key: keyof MonitorFilters; value: string }
  | { type: 'SELECT'; id: string | null }
  | { type: 'SET_OBSERVATIONS'; observations: EventObservation[] }
  | { type: 'TOGGLE_LAYER'; id: string }
  | { type: 'SET_LAYER_ENABLED'; id: string }
  | { type: 'TOGGLE_PIN'; id: string }
  | { type: 'SET_HEALTH'; configuredSources: number; state: FeedHealthState; error?: string | null }

export const initialMonitorState: MonitorState = {
  observations: [], selectedObservationId: null, enabledLayers: new Set(),
  filters: { region: 'ALL', source: 'ALL', confidence: 'ALL', freshness: 'ALL', timeRange: '24H', minimumMagnitude: 'ALL' },
  pinnedObservations: new Set(), feedHealthSummary: { configuredSources: 0, state: 'UNKNOWN', healthy: 0, degraded: 0, offline: 0, error: null }, systemState: 'ONLINE',
}

export function monitorReducer(state: MonitorState, action: MonitorAction): MonitorState {
  if (action.type === 'SET_FILTER') return { ...state, filters: { ...state.filters, [action.key]: action.value } as MonitorFilters }
  if (action.type === 'SELECT') return { ...state, selectedObservationId: action.id }
  if (action.type === 'SET_OBSERVATIONS') return { ...state, observations: action.observations, selectedObservationId: action.observations.some((item) => item.id === state.selectedObservationId) ? state.selectedObservationId : null }
  if (action.type === 'SET_HEALTH') return { ...state, feedHealthSummary: { configuredSources: action.configuredSources, state: action.state, healthy: action.state === 'HEALTHY' ? 1 : 0, degraded: action.state === 'DEGRADED' ? 1 : 0, offline: action.state === 'OFFLINE' ? 1 : 0, error: action.error ?? null } }
  if (action.type === 'SET_LAYER_ENABLED') return { ...state, enabledLayers: new Set([...state.enabledLayers, action.id]) }
  const key = action.type === 'TOGGLE_LAYER' ? 'enabledLayers' : 'pinnedObservations'
  const values = new Set(state[key]); values.has(action.id) ? values.delete(action.id) : values.add(action.id)
  return { ...state, [key]: values }
}

export function filteredObservations(state: MonitorState, now = Date.now()): EventObservation[] {
  const rangeHours = { '1H': 1, '6H': 6, '24H': 24, '7D': 168 }[state.filters.timeRange]
  return state.observations.filter((item) => {
    if (!state.enabledLayers.has('earthquakes') || item.event_type !== 'EARTHQUAKE') return false
    if (state.filters.source !== 'ALL' && item.source_id !== state.filters.source) return false
    if (state.filters.freshness !== 'ALL' && item.freshness_state !== state.filters.freshness) return false
    if (state.filters.confidence === 'KNOWN' && item.confidence === null) return false
    if (state.filters.confidence === 'UNKNOWN' && item.confidence !== null) return false
    if (now - Date.parse(item.observed_at) > rangeHours * 3_600_000) return false
    const magnitude = typeof item.properties.magnitude === 'number' ? item.properties.magnitude : null
    return state.filters.minimumMagnitude === 'ALL' || (magnitude !== null && magnitude >= Number(state.filters.minimumMagnitude))
  })
}

export function sortedObservations(observations: EventObservation[]): EventObservation[] {
  return [...observations].sort((a, b) => Date.parse(b.observed_at || b.retrieved_at) - Date.parse(a.observed_at || a.retrieved_at))
}
