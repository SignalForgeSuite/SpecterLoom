export type ModuleId = 'home' | 'investigation' | 'monitor' | 'timeline' | 'global-context' | 'newsroom' | 'camera-atlas' | 'vigilance' | 'sources' | 'alerts' | 'field' | 'research' | 'settings'
export type SystemState = 'ONLINE' | 'DEGRADED' | 'OFFLINE'
export type FeedHealthState = 'HEALTHY' | 'DEGRADED' | 'OFFLINE' | 'UNKNOWN'
export type FreshnessState = 'LIVE' | 'RECENT' | 'STALE' | 'UNKNOWN' | 'OFFLINE_CACHE'
export type CacheState = 'CURRENT' | 'AVAILABLE' | 'EMPTY'
export type VerificationState = 'UNVERIFIED' | 'SOURCE_REPORTED' | 'CORROBORATED' | 'VERIFIED' | 'DISPUTED'

/** Mirrors backend EventObservationInput plus the identity assigned by persistence. */
export interface EventObservation {
  id: string
  event_type: string
  entity_type: string | null
  label: string
  latitude: number | null
  longitude: number | null
  geometry: Record<string, unknown> | null
  observed_at: string
  source_updated_at: string | null
  retrieved_at: string
  first_observed: string
  last_observed: string
  source_id: string
  source_record_id: string
  source_reference: string | null
  confidence: number | null
  verification_state: VerificationState
  freshness_state: FreshnessState
  severity: string | null
  status: string | null
  properties: Record<string, unknown>
  raw_evidence_ref: string | null
  evidence_hash: string | null
  tags: string[]
  case_links: number[]
  cached_at: string | null
  last_successful_refresh: string | null
  source_health_at_cache: FeedHealthState
  cache_state: CacheState
}

export interface ObservationHandoffRequest {
  action: 'SHOW_ON_MAP' | 'SHOW_IN_GRAPH' | 'ADD_TO_CASE' | 'PIN_EVENT' | 'CREATE_NOTE'
  observation: EventObservation
  investigation_id?: number
}

export interface ModuleHandoff<T = Record<string, unknown>> {
  schema_version: 1
  handoff_id: string
  source_module: ModuleId
  destination_module: ModuleId
  object_type: 'OBSERVATION' | 'ENTITY' | 'ALERT' | 'EVIDENCE'
  object_id: string
  investigation_id?: number
  payload: T
  created_at: string
}

export interface SavedWorkspaceLayout {
  id: string
  name: string
  windows: Array<{ module: ModuleId; display_hint?: string; x?: number; y?: number; width?: number; height?: number }>
}
