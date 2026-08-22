export type ModuleId = 'home' | 'investigation' | 'monitor' | 'sources' | 'alerts' | 'field' | 'research' | 'settings'
export type SystemState = 'ONLINE' | 'DEGRADED' | 'OFFLINE'
export type FeedHealthState = 'HEALTHY' | 'DEGRADED' | 'OFFLINE' | 'UNKNOWN'
export type FreshnessState = 'LIVE' | 'RECENT' | 'STALE' | 'UNKNOWN' | 'OFFLINE_CACHE'
export type VerificationState = 'UNVERIFIED' | 'SOURCE_REPORTED' | 'CORROBORATED' | 'VERIFIED' | 'DISPUTED'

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
