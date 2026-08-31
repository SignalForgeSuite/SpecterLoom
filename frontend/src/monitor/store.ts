import type { EventObservation, FeedHealthState, FreshnessState, SystemState } from '../core/contracts'

export type MonitorTimeRange = '1H' | '6H' | '12H' | '24H' | '72H' | '7D' | 'ALL'
export interface MonitorFilters {
  region: string
  source: string
  verification: 'ALL' | EventObservation['verification_state']
  freshness: 'ALL' | FreshnessState
  timeRange: MonitorTimeRange
  minimumMagnitude: 'ALL' | '1' | '2' | '3' | '4' | '5' | '6'
  weatherSeverity: string
  weatherUrgency: string
  weatherCertainty: string
  minimumCustomersAffected: 'ALL' | '100' | '1000' | '10000' | '50000'
  outageStatus: string
  transportEventType: string
  transportStatus: string
  transportSeverity: string
  roadRegion: string
}
export interface MonitorState {
  observations: EventObservation[]
  selectedObservationId: string | null
  selectedTrackId: string | null
  trackedTrackId: string | null
  enabledLayers: ReadonlySet<string>
  filters: MonitorFilters
  pinnedObservations: ReadonlySet<string>
  feedHealthSummary: { configuredSources: number; state: FeedHealthState; healthy: number; degraded: number; offline: number; error: string | null; lastAttemptAt: string | null; lastSuccessAt: string | null; consecutiveFailures: number; cachedObservations: number; cacheState: 'CURRENT' | 'AVAILABLE' | 'EMPTY' }
  systemState: SystemState
  sourceHealth: Record<string, FeedHealthState>
  sourceDiagnostics: SourceDiagnostic[]
  projection: '2D' | 'ABSTRACT_3D' | 'GLOBE'
}
export interface SourceDiagnostic { sourceId: string; name: string; status: FeedHealthState; error: string | null; cacheStatus: 'CURRENT' | 'AVAILABLE' | 'EMPTY'; lastSuccessAt: string | null }
export function sourceDisplayName(name: string): string { return name.toUpperCase().replace(' — INTERRUPTIONS DE SERVICE', ' POWER') }
export type MonitorAction =
  | { type: 'SET_FILTER'; key: keyof MonitorFilters; value: string }
  | { type: 'SELECT'; id: string | null }
  | { type: 'SELECT_TRACK'; id: string | null }
  | { type: 'TRACK'; id: string | null }
  | { type: 'SET_PROJECTION'; projection: '2D' | 'ABSTRACT_3D' | 'GLOBE' }
  | { type: 'SET_OBSERVATIONS'; observations: EventObservation[] }
  | { type: 'TOGGLE_LAYER'; id: string }
  | { type: 'SET_LAYER_ENABLED'; id: string }
  | { type: 'TOGGLE_PIN'; id: string }
  | { type: 'SET_HEALTH'; configuredSources: number; state: FeedHealthState; systemState?: SystemState; healthy?: number; degraded?: number; offline?: number; error?: string | null; lastAttemptAt?: string | null; lastSuccessAt?: string | null; consecutiveFailures?: number; cachedObservations?: number; cacheState?: 'CURRENT' | 'AVAILABLE' | 'EMPTY' }
  | { type: 'SET_SOURCE_HEALTH'; health: Record<string, FeedHealthState> }
  | { type: 'SET_SOURCE_DIAGNOSTICS'; diagnostics: SourceDiagnostic[] }

export const initialMonitorState: MonitorState = {
  observations: [], selectedObservationId: null, selectedTrackId: null, trackedTrackId: null, enabledLayers: new Set(),
  filters: { region: 'ALL', source: 'ALL', verification: 'ALL', freshness: 'ALL', timeRange: '24H', minimumMagnitude: 'ALL', weatherSeverity: 'ALL', weatherUrgency: 'ALL', weatherCertainty: 'ALL', minimumCustomersAffected: 'ALL', outageStatus: 'ACTIVE', transportEventType: 'ALL', transportStatus: 'ACTIVE', transportSeverity: 'ALL', roadRegion: 'ALL' },
  pinnedObservations: new Set(), sourceHealth: {}, sourceDiagnostics: [], feedHealthSummary: { configuredSources: 0, state: 'UNKNOWN', healthy: 0, degraded: 0, offline: 0, error: null, lastAttemptAt: null, lastSuccessAt: null, consecutiveFailures: 0, cachedObservations: 0, cacheState: 'EMPTY' }, systemState: 'DEGRADED', projection: '2D',
}

export function monitorReducer(state: MonitorState, action: MonitorAction): MonitorState {
  if (action.type === 'SET_FILTER') return { ...state, filters: { ...state.filters, [action.key]: action.value } as MonitorFilters }
  if (action.type === 'SELECT') return { ...state, selectedObservationId: action.id, selectedTrackId: null }
  if (action.type === 'SELECT_TRACK') return { ...state, selectedTrackId: action.id, selectedObservationId: null }
  if (action.type === 'TRACK') return { ...state, trackedTrackId: action.id, selectedTrackId: action.id ?? state.selectedTrackId }
  if (action.type === 'SET_PROJECTION') return { ...state, projection: action.projection }
  if (action.type === 'SET_OBSERVATIONS') return { ...state, observations: action.observations, selectedObservationId: action.observations.some((item) => item.id === state.selectedObservationId) ? state.selectedObservationId : null }
  if (action.type === 'SET_SOURCE_HEALTH') return { ...state, sourceHealth: action.health }
  if (action.type === 'SET_SOURCE_DIAGNOSTICS') return { ...state, sourceDiagnostics: action.diagnostics }
  if (action.type === 'SET_HEALTH') return { ...state, systemState: action.systemState ?? state.systemState, feedHealthSummary: { configuredSources: action.configuredSources, state: action.state, healthy: action.healthy ?? (action.state === 'HEALTHY' ? 1 : 0), degraded: action.degraded ?? (action.state === 'DEGRADED' || action.state === 'UNKNOWN' ? 1 : 0), offline: action.offline ?? (action.state === 'OFFLINE' ? 1 : 0), error: action.error ?? null, lastAttemptAt: action.lastAttemptAt ?? null, lastSuccessAt: action.lastSuccessAt ?? null, consecutiveFailures: action.consecutiveFailures ?? 0, cachedObservations: action.cachedObservations ?? state.observations.length, cacheState: action.cacheState ?? (state.observations.length ? 'AVAILABLE' : 'EMPTY') } }
  if (action.type === 'SET_LAYER_ENABLED') return { ...state, enabledLayers: new Set([...state.enabledLayers, action.id]) }
  const key = action.type === 'TOGGLE_LAYER' ? 'enabledLayers' : 'pinnedObservations'
  const values = new Set(state[key]); values.has(action.id) ? values.delete(action.id) : values.add(action.id)
  return { ...state, [key]: values }
}

export function filteredObservations(state: MonitorState, now = Date.now()): EventObservation[] {
  const rangeHours = { '1H': 1, '6H': 6, '12H': 12, '24H': 24, '72H': 72, '7D': 168, 'ALL': Infinity }[state.filters.timeRange]
  return state.observations.filter((item) => {
    if (item.event_type === 'EARTHQUAKE' && !state.enabledLayers.has('earthquakes')) return false
    if (item.event_type === 'WEATHER_ALERT' && !state.enabledLayers.has('weather')) return false
    if (item.event_type === 'THERMAL_DETECTION' && !state.enabledLayers.has('wildfires')) return false
    if (item.event_type === 'POWER_OUTAGE' && !state.enabledLayers.has('power')) return false
    const transport = ['ROAD_CLOSURE','TRAFFIC_INCIDENT','CONSTRUCTION','HAZARD','MAJOR_DELAY','TRANSIT_DISRUPTION'].includes(item.event_type)
    if (transport && !state.enabledLayers.has('roads')) return false
    if (!['EARTHQUAKE', 'WEATHER_ALERT', 'THERMAL_DETECTION', 'POWER_OUTAGE'].includes(item.event_type) && !transport) return false
    if (state.filters.source !== 'ALL' && item.source_id !== state.filters.source) return false
    if (state.filters.freshness !== 'ALL' && item.freshness_state !== state.filters.freshness) return false
    if (state.filters.verification !== 'ALL' && item.verification_state !== state.filters.verification) return false
    const observedAt = Date.parse(item.observed_at)
    if (!Number.isFinite(observedAt) || now - observedAt > rangeHours * 3_600_000) return false
    const magnitude = typeof item.properties.magnitude === 'number' ? item.properties.magnitude : null
    if (item.event_type === 'EARTHQUAKE' && state.filters.minimumMagnitude !== 'ALL' && (magnitude === null || magnitude < Number(state.filters.minimumMagnitude))) return false
    if (item.event_type === 'WEATHER_ALERT') {
      if (state.filters.weatherSeverity !== 'ALL' && (item.severity ?? 'Unknown') !== state.filters.weatherSeverity) return false
      if (state.filters.weatherUrgency !== 'ALL' && String(item.properties.urgency ?? 'Unknown') !== state.filters.weatherUrgency) return false
      if (state.filters.weatherCertainty !== 'ALL' && String(item.properties.certainty ?? 'Unknown') !== state.filters.weatherCertainty) return false
    }
    if (item.event_type === 'POWER_OUTAGE') {
      if (state.filters.outageStatus !== 'ALL' && item.status !== state.filters.outageStatus) return false
      const affected = typeof item.properties.customers_affected === 'number' ? item.properties.customers_affected : null
      if (state.filters.minimumCustomersAffected !== 'ALL' && affected !== null && affected < Number(state.filters.minimumCustomersAffected)) return false
      if (state.filters.minimumCustomersAffected !== 'ALL' && affected === null) return false
    }
    if (transport) {
      if (state.filters.transportEventType !== 'ALL' && item.event_type !== state.filters.transportEventType) return false
      if (state.filters.transportStatus !== 'ALL' && item.status !== state.filters.transportStatus) return false
      if (state.filters.transportSeverity !== 'ALL' && (item.severity ?? 'UNKNOWN') !== state.filters.transportSeverity) return false
      if (state.filters.roadRegion !== 'ALL' && String(item.properties.area ?? 'UNKNOWN') !== state.filters.roadRegion) return false
    }
    return true
  })
}

export type EmptyObservationCause = 'NO_DATA' | 'TIME_RANGE' | 'SOURCE' | 'FRESHNESS' | 'VERIFICATION' | 'ACTIVE_LAYERS' | 'OTHER_FILTERS'
export interface ObservationVisibilityDiagnosis {
  cause: EmptyObservationCause | null
  totalAvailable: number
  visible: number
  timeRange: MonitorTimeRange
  newestAvailableAt: string | null
  oldestAvailableAt: string | null
}

const observationLayers = new Set(['earthquakes', 'weather', 'wildfires', 'power', 'roads'])

/** Diagnoses an empty view by changing one filter dimension at a time. */
export function observationVisibilityDiagnosis(state: MonitorState, now = Date.now()): ObservationVisibilityDiagnosis {
  const visible = filteredObservations(state, now).length
  const timestamps = state.observations.map(item => Date.parse(item.observed_at)).filter(Number.isFinite)
  const base = {
    totalAvailable: state.observations.length,
    visible,
    timeRange: state.filters.timeRange,
    newestAvailableAt: timestamps.length ? new Date(Math.max(...timestamps)).toISOString() : null,
    oldestAvailableAt: timestamps.length ? new Date(Math.min(...timestamps)).toISOString() : null,
  }
  if (state.observations.length === 0) return { ...base, cause: 'NO_DATA' }
  if (visible > 0) return { ...base, cause: null }
  const withFilter = (filters: Partial<MonitorFilters>) => filteredObservations({ ...state, filters: { ...state.filters, ...filters } }, now).length > 0
  if (state.filters.timeRange !== 'ALL' && withFilter({ timeRange: 'ALL' })) return { ...base, cause: 'TIME_RANGE' }
  if (state.filters.source !== 'ALL' && withFilter({ source: 'ALL' })) return { ...base, cause: 'SOURCE' }
  if (state.filters.freshness !== 'ALL' && withFilter({ freshness: 'ALL' })) return { ...base, cause: 'FRESHNESS' }
  if (state.filters.verification !== 'ALL' && withFilter({ verification: 'ALL' })) return { ...base, cause: 'VERIFICATION' }
  const allLayers = new Set([...state.enabledLayers, ...observationLayers])
  if (filteredObservations({ ...state, enabledLayers: allLayers }, now).length > 0) return { ...base, cause: 'ACTIVE_LAYERS' }
  return { ...base, cause: 'OTHER_FILTERS' }
}

export function sortedObservations(observations: EventObservation[]): EventObservation[] {
  return [...observations].sort((a, b) => Date.parse(b.observed_at || b.retrieved_at) - Date.parse(a.observed_at || a.retrieved_at))
}
