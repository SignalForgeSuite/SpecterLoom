import type { EventObservation, FeedHealthState, FreshnessState, SystemState } from '../core/contracts'

export type MonitorTimeRange = '1H' | '6H' | '24H' | '7D'
export interface MonitorFilters { region: string; source: string; confidence: 'ALL' | 'KNOWN' | 'UNKNOWN'; freshness: 'ALL' | FreshnessState; timeRange: MonitorTimeRange }
export interface MonitorState {
  observations: EventObservation[]
  selectedObservationId: string | null
  enabledLayers: ReadonlySet<string>
  filters: MonitorFilters
  pinnedObservations: ReadonlySet<string>
  feedHealthSummary: { configuredSources: number; state: FeedHealthState }
  systemState: SystemState
}
export type MonitorAction =
  | { type: 'SET_FILTER'; key: keyof MonitorFilters; value: string }
  | { type: 'SELECT'; id: string | null }
  | { type: 'SET_OBSERVATIONS'; observations: EventObservation[] }
  | { type: 'TOGGLE_LAYER'; id: string }
  | { type: 'TOGGLE_PIN'; id: string }

export const initialMonitorState: MonitorState = {
  observations: [], selectedObservationId: null, enabledLayers: new Set(),
  filters: { region: 'ALL', source: 'ALL', confidence: 'ALL', freshness: 'ALL', timeRange: '24H' },
  pinnedObservations: new Set(), feedHealthSummary: { configuredSources: 0, state: 'UNKNOWN' }, systemState: 'ONLINE',
}

export function monitorReducer(state: MonitorState, action: MonitorAction): MonitorState {
  if (action.type === 'SET_FILTER') return { ...state, filters: { ...state.filters, [action.key]: action.value } as MonitorFilters }
  if (action.type === 'SELECT') return { ...state, selectedObservationId: action.id }
  if (action.type === 'SET_OBSERVATIONS') return { ...state, observations: action.observations, selectedObservationId: action.observations.some((item) => item.id === state.selectedObservationId) ? state.selectedObservationId : null }
  const key = action.type === 'TOGGLE_LAYER' ? 'enabledLayers' : 'pinnedObservations'
  const values = new Set(state[key]); values.has(action.id) ? values.delete(action.id) : values.add(action.id)
  return { ...state, [key]: values }
}

export function sortedObservations(observations: EventObservation[]): EventObservation[] {
  return [...observations].sort((a, b) => Date.parse(b.observed_at || b.retrieved_at) - Date.parse(a.observed_at || a.retrieved_at))
}
