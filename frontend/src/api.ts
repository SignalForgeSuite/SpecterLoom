const runtimeConfig = globalThis as typeof globalThis & { __SPECTERLOOM_API_BASE_URL__?: string }
const configuredApiBaseUrl = runtimeConfig.__SPECTERLOOM_API_BASE_URL__ ?? 'http://127.0.0.1:8000'
// A Vercel-hosted browser must never call the operator's localhost.
// Preserve local desktop development and explicit non-loopback API endpoints.
const hostedBrowser = typeof window !== 'undefined' && window.location.protocol === 'https:' &&
  !['localhost', '127.0.0.1'].includes(window.location.hostname)
const loopbackApi = ['http://127.0.0.1', 'http://localhost', 'https://127.0.0.1', 'https://localhost'].some(origin => configuredApiBaseUrl === origin || configuredApiBaseUrl.startsWith(`${origin}:`))
export const API_BASE_URL = hostedBrowser && loopbackApi ? '/api' : configuredApiBaseUrl
let accessToken: string | null = typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem('specterloom.session')
export function setAccessToken(token: string | null) { accessToken = token; if (typeof sessionStorage !== 'undefined') { if (token) sessionStorage.setItem('specterloom.session', token); else sessionStorage.removeItem('specterloom.session') } }
const authHeaders = (): Record<string, string> => accessToken ? { Authorization: `Bearer ${accessToken}` } : {}
export type UserRole = 'OPERATOR' | 'RESEARCHER' | 'MANAGER' | 'ADMIN'
export interface AuthUser { id: number; username: string; display_name: string; role: UserRole; is_active: boolean; last_login_at: string | null }
export interface LoginResult { access_token: string; token_type: 'bearer'; expires_at: string; user: AuthUser }
export interface MonitorSource { id: string; name: string; source_type: string; geography: string; requires_credentials: boolean; configured: boolean; supports_history: boolean; supports_live: boolean; supports_offline_cache: boolean; license: string; attribution: string; feed_url: string }
export interface FeedHealth { source_id: string; status: import('./core/contracts').FeedHealthState; last_attempt_at: string | null; last_success_at: string | null; last_failure_at: string | null; consecutive_failures: number; last_error: string | null; fetched_record_count: number; cache_status: import('./core/contracts').CacheState; geographic_coverage: string | null }
export interface MonitorStatus { system_state: import('./core/contracts').SystemState; configured_sources: number; healthy: number; degraded: number; offline: number; cached_observations: number; cache_state: import('./core/contracts').CacheState; last_success_at: string | null }
export interface AircraftSnapshot { tracks: import('./mobility/trackEngine').MobilityFix[]; primary_provider: 'OPEN_SKY'; fallback_provider: 'ADSB_LOL'; active_provider: 'OPEN_SKY' | 'ADSB_LOL' | null; status: 'HEALTHY' | 'FALLBACK_ACTIVE' | 'DEGRADED' | 'OFFLINE'; last_attempt: string; last_success: string | null; records_received: number; latency_ms: number | null; cached: boolean; error_category: string | null }
export interface GlobalContextMetric { indicator: string; value: number | null; unit: string; observation_year: number | null; freshness: 'RECENT_STATISTICAL' | 'AGING_STATISTICAL' | 'STALE_STATISTICAL' | 'UNKNOWN' }
export interface CountryContext { country_code: string; country_name: string; source: string; source_url: string; retrieved_at: string; latest_observation_year: number | null; freshness: GlobalContextMetric['freshness']; truth_semantics: string; provenance: { provider: string; api_version: string; authentication: string; method: string }; metrics: Record<string, GlobalContextMetric> }

export type TransformStatus = 'READY' | 'RUNNING' | 'SUCCESS' | 'ERROR'

export type InvestigationStatus = 'OPEN' | 'ARCHIVED'
export interface Investigation { id: number; name: string; description: string | null; target: string; status: InvestigationStatus; created_at: string; updated_at: string }
export interface InvestigationUpdate { name: string; description: string | null; status: InvestigationStatus }
export type EntityType = 'IMAGE' | 'PERSON' | 'EMAIL' | 'PHONE' | 'USERNAME' | 'DOMAIN' | 'IP' | 'HOST' | 'DNS_RECORD' | 'SOURCE' | 'NETWORK' | 'ASN' | 'ORGANIZATION' | 'REGISTRAR' | 'CERTIFICATE' | 'BUSINESS' | 'ADDRESS' | 'LOCATION' | 'PLACE'
export interface Entity { id: number; investigation_id: number; entity_type: EntityType; value: string; normalized_value: string; attributes: string | null; created_at: string }
export interface Relationship { id: number; investigation_id: number; source_entity_id: number; target_entity_id: number; relationship_type: string; created_at: string }
export interface Evidence { id: number; investigation_id: number; evidence_class: string; source_name: string; transform_name: string; raw_data: string; sha256: string; created_at: string }
export interface TransformResult { investigation_id: number; transform: string; target: string; entities: Entity[]; relationships: Relationship[]; evidence: Evidence[] }
export interface InvestigationDetail { investigation: Investigation; entities: Entity[]; relationships: Relationship[]; evidence: Evidence[] }
export interface ImageIngestResult { investigation_id: number; entity: Entity; evidence: Evidence; relationships: Relationship[]; facts: Record<string, unknown>; reused: boolean }
export type ManualEntityType = 'BUSINESS' | 'ADDRESS' | 'PLACE' | 'EMAIL' | 'PHONE' | 'USERNAME' | 'PERSON'
export interface ManualEntityInput { entity_type: ManualEntityType; value: string; source_name?: string; source_reference?: string; notes?: string }
export interface EntityIngestResult { investigation_id: number; entity: Entity; evidence: Evidence; reused: boolean }
export interface ObservationHandoffResult { investigation: Investigation; entity: Entity; source_entity: Entity; relationship: Relationship; evidence: Evidence; reused: boolean; message: string }

class ApiError extends Error {
  constructor(message: string, readonly status?: number) { super(message); this.name = 'ApiError' }
}

async function post<T>(path: string, body: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) })
  } catch { throw new ApiError('Backend unavailable') }
  if (!response.ok) {
    let detail = ''
    try {
      const payload = await response.json() as { detail?: string | Array<{ msg?: string }> }
      detail = typeof payload.detail === 'string' ? payload.detail : payload.detail?.map((item) => item.msg).filter(Boolean).join('; ') ?? ''
    } catch { /* Use the status fallback for non-JSON server errors. */ }
    throw new ApiError(detail || `Backend request failed (${response.status})`, response.status)
  }
  return response.json() as Promise<T>
}

async function get<T>(path: string): Promise<T> {
  let response: Response
  try { response = await fetch(`${API_BASE_URL}${path}`, { headers: authHeaders() }) }
  catch { throw new ApiError('Backend unavailable') }
  if (!response.ok) {
    let detail = ''
    try {
      const payload = await response.json() as { detail?: string }
      detail = payload.detail ?? ''
    } catch { /* Use the status fallback for non-JSON server errors. */ }
    throw new ApiError(detail || `Backend request failed (${response.status})`, response.status)
  }
  return response.json() as Promise<T>
}

async function patch<T>(path: string, body: unknown): Promise<T> {
  let response: Response
  try { response = await fetch(`${API_BASE_URL}${path}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) }) }
  catch { throw new ApiError('Backend unavailable') }
  if (!response.ok) {
    let detail = ''
    try {
      const payload = await response.json() as { detail?: string | Array<{ msg?: string }> }
      detail = typeof payload.detail === 'string' ? payload.detail : payload.detail?.map((item) => item.msg).filter(Boolean).join('; ') ?? ''
    } catch { /* Use the status fallback for non-JSON server errors. */ }
    throw new ApiError(detail || `Backend request failed (${response.status})`, response.status)
  }
  return response.json() as Promise<T>
}

export async function listInvestigations(): Promise<Investigation[]> {
  try { return await get('/investigations') }
  catch (error) {
    if (error instanceof ApiError && error.message !== 'Backend unavailable') throw new Error(`Investigation history failed: ${error.message}`)
    throw error
  }
}

export async function login(username: string, password: string): Promise<LoginResult> { return post('/auth/login', { username, password }) }
export async function currentUser(): Promise<AuthUser> { return get('/auth/me') }
export async function listMonitorSources(): Promise<MonitorSource[]> { return get('/sources') }
export async function listMonitorObservations(): Promise<import('./core/contracts').EventObservation[]> { return get('/monitor/observations') }
export async function getSourceHealth(id = 'usgs-earthquake'): Promise<FeedHealth> { return get(`/sources/${encodeURIComponent(id)}/health`) }
export async function getMonitorStatus(): Promise<MonitorStatus> { return get('/monitor/status') }
export async function getCountryContext(countryCode: string): Promise<CountryContext> { return get(`/context/country/${encodeURIComponent(countryCode.trim())}`) }
export interface CountryTrend { country_code: string; country_name: string; metric_key: string; indicator: string; unit: string; points: Array<{year: number; value: number}>; source: string; source_url: string; retrieved_at: string; truth_semantics: string }
export async function getCountryTrend(countryCode: string, metricKey: string): Promise<CountryTrend> { return get(`/context/country/${encodeURIComponent(countryCode.trim())}/trend/${encodeURIComponent(metricKey)}`) }

export async function getAircraftSnapshot(bounds = { lamin: 24, lomin: -125, lamax: 50, lomax: -66 }): Promise<AircraftSnapshot> { const query = new URLSearchParams(Object.entries(bounds).map(([key, value]) => [key, String(value)])); return get(`/monitor/mobility/aircraft?${query}`) }
export async function refreshUsgsEarthquakes(): Promise<{ source_id: string; health: string; created: number; updated: number; observations: number }> { return post('/sources/usgs-earthquake/refresh', {}) }
export async function refreshNwsAlerts(): Promise<{ source_id: string; health: string; created: number; updated: number; observations: number }> { return post('/sources/nws-alerts/refresh', {}) }
export async function refreshFirmsThermal(): Promise<{ source_id: string; health: string; created: number; updated: number; observations: number }> { return post('/sources/nasa-firms/refresh', {}) }
export async function refreshRoadTransport(): Promise<{ source_id: string; health: string; created: number; updated: number; observations: number }> { return post('/sources/drivebc-open511/refresh', {}) }
export async function refreshPowerOutages(): Promise<{ source_id: string; health: string; created: number; updated: number; observations: number }> { return post('/sources/hydro-quebec-outages/refresh', {}) }
export async function preserveMonitorObservation(observationId: string, target: { investigation_id: number } | { new_investigation: { name: string; target: string } }): Promise<ObservationHandoffResult> {
  try { return await post(`/monitor/observations/${encodeURIComponent(observationId)}/handoff`, target) }
  catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 401) throw new Error('Your session is no longer authorized. Sign in and retry.')
      if (error.status === 404) throw new Error(error.message)
      if (error.status === 422) throw new Error(`Handoff validation failed: ${error.message}`)
      if (error.message !== 'Backend unavailable') throw new Error(`Persistence error: ${error.message}`)
    }
    throw error
  }
}
export async function logout(): Promise<void> {
  try { await fetch(`${API_BASE_URL}/auth/logout`, { method: 'POST', headers: authHeaders() }) } finally { setAccessToken(null) }
}

export async function getInvestigation(id: number): Promise<InvestigationDetail> {
  try { return await get(`/investigations/${id}`) }
  catch (error) {
    if (error instanceof ApiError && error.message !== 'Backend unavailable') throw new Error(`Investigation reopen failed: ${error.message}`)
    throw error
  }
}

export async function createInvestigation(target: string): Promise<Investigation> {
  try { return await post('/investigations', { name: `Investigation: ${target}`, target }) }
  catch (error) {
    if (error instanceof ApiError && error.message !== 'Backend unavailable') throw new Error(`Investigation creation failed: ${error.message}`)
    throw error
  }
}

export async function updateInvestigation(id: number, metadata: InvestigationUpdate): Promise<Investigation> {
  try { return await patch(`/investigations/${id}`, metadata) }
  catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 404) throw new Error('Investigation not found')
      if (error.status === 422) throw new Error(`Invalid case metadata: ${error.message}`)
      if (error.message !== 'Backend unavailable') throw new Error(`Case persistence failed: ${error.message}`)
    }
    throw error
  }
}

export async function executeDnsTransform(id: number, domain: string, entityId?: number): Promise<TransformResult> {
  try { return await post(`/investigations/${id}/transforms/dns`, { domain, ...(entityId === undefined ? {} : { entity_id: entityId }) }) }
  catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 422) throw new Error(`Invalid domain: ${error.message}`)
      if (error.message !== 'Backend unavailable') throw new Error(`DNS lookup failed: ${error.message}`)
    }
    throw error
  }
}

export async function executeRdapTransform(id: number, entityId: number): Promise<TransformResult> {
  try { return await post(`/investigations/${id}/transforms/rdap`, { entity_id: entityId }) }
  catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 404) throw new Error(`Entity no longer exists: ${error.message}`)
      if (error.status === 422) throw new Error(`Transform unsupported: ${error.message}`)
      if (error.message !== 'Backend unavailable') throw new Error(`RDAP lookup unavailable: ${error.message}`)
    }
    throw error
  }
}

export async function executeCtTransform(id: number, entityId: number): Promise<TransformResult> {
  try { return await post(`/investigations/${id}/transforms/ct`, { entity_id: entityId }) }
  catch (error) {
    if (error instanceof ApiError && error.message !== 'Backend unavailable') throw new Error(`CT lookup unavailable: ${error.message}`)
    throw error
  }
}

export async function executeGeocodeTransform(id: number, entityId: number): Promise<TransformResult> {
  try { return await post(`/investigations/${id}/transforms/geocode`, { entity_id: entityId }) }
  catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 422) throw new Error(`Transform unsupported: ${error.message}`)
      if (error.message !== 'Backend unavailable') throw new Error(`Geocode lookup unavailable: ${error.message}`)
    }
    throw error
  }
}

export async function executeEmailDomainTransform(id: number, entityId: number): Promise<TransformResult> {
  try { return await post(`/investigations/${id}/transforms/email-domain`, { entity_id: entityId }) }
  catch (error) {
    if (error instanceof ApiError && error.message !== 'Backend unavailable') throw new Error(`Email domain extraction failed: ${error.message}`)
    throw error
  }
}

export interface ImageUploadInput { file: File; source_name?: string; source_reference?: string; notes?: string }

export async function uploadInvestigationImage(id: number, input: ImageUploadInput): Promise<ImageIngestResult> {
  const form = new FormData()
  form.append('file', input.file)
  if (input.source_name?.trim()) form.append('source_name', input.source_name.trim())
  if (input.source_reference?.trim()) form.append('source_reference', input.source_reference.trim())
  if (input.notes?.trim()) form.append('notes', input.notes.trim())
  let response: Response
  try { response = await fetch(`${API_BASE_URL}/investigations/${id}/images`, { method: 'POST', headers: authHeaders(), body: form }) }
  catch { throw new ApiError('Backend unavailable') }
  if (!response.ok) {
    let detail = `Image upload failed (${response.status})`
    try { detail = (await response.json() as { detail?: string }).detail ?? detail } catch { /* retain status */ }
    throw new ApiError(detail, response.status)
  }
  return response.json() as Promise<ImageIngestResult>
}

const CONTACT_TYPES: readonly ManualEntityType[] = ['PERSON', 'EMAIL', 'PHONE', 'USERNAME']

export async function addInvestigationEntity(id: number, input: ManualEntityInput): Promise<EntityIngestResult> {
  const value = input.value.trim()
  if (!id) throw new Error('No active investigation')
  if (!value) throw new Error('Value is required')
  const supported: readonly ManualEntityType[] = ['BUSINESS', 'ADDRESS', 'PLACE', ...CONTACT_TYPES]
  if (!supported.includes(input.entity_type)) throw new Error('Unsupported entity type')
  const sourceName = input.source_name?.trim()
  const sourceReference = input.source_reference?.trim()
  const contact = CONTACT_TYPES.includes(input.entity_type)
  if (contact && (!sourceName || !sourceReference)) throw new Error(`${input.entity_type} provenance requires source name and source reference`)
  const path = contact ? `/investigations/${id}/entities/contact` : `/investigations/${id}/entities`
  const body = contact
    ? { entity_type: input.entity_type, value, source_name: sourceName, source_reference: sourceReference, raw_observation: input.notes?.trim() || null }
    : { entity_type: input.entity_type, value, source_name: sourceName || 'Manual Investigation Entry', source_reference: sourceReference || null, notes: input.notes?.trim() || null }
  try { return await post(path, body) }
  catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 422) throw new Error(error.message)
      if (error.message !== 'Backend unavailable') throw new Error(`Persistence failure: ${error.message}`)
    }
    throw error
  }
}


export interface NewsArticle { title: string; url: string; publisher: string; discovered_at: string | null; language: string }
export interface NewsCoverage { articles: NewsArticle[]; provider: string; retrieved_at: string; query_location: string; query_topic: string; truth_semantics: string; note: string }
export interface PlaceSearchResult { name: string; latitude: number; longitude: number; bounds: { south: number; north: number; west: number; east: number } | null; source: string }
export interface PlaceSearchResponse { locations: PlaceSearchResult[]; retrieved_at: string; source: string }
export async function searchPlaces(query: string): Promise<PlaceSearchResponse> { return get(`/locations/search?q=${encodeURIComponent(query)}`) }
export async function getRelatedNews(location: string, topic: string): Promise<NewsCoverage> { return get(`/news/coverage?location=${encodeURIComponent(location)}&topic=${encodeURIComponent(topic)}`) }


export interface BroadcastChannel { id: string; name: string; region: string; language: string; channel_url: string; live_page_url: string; broadcast_state: 'NOT_CHECKED' }
export interface BroadcastDirectory { channels: BroadcastChannel[]; note: string }
export interface ResolvedBroadcast { video_id: string; watch_url: string; embed_url: string; title: string; publisher: string; embeddable: boolean; live_state: 'UNKNOWN' | 'LIVE_CONFIRMED' | 'UPCOMING' | 'NOT_LIVE'; live_checked_at: string | null; metadata_checked_at: string; provider: string; disclaimer: string }
export function getBroadcastChannels(): Promise<BroadcastDirectory> { return get('/broadcasts/channels') }
export function resolveBroadcast(url: string): Promise<ResolvedBroadcast> { return get(`/broadcasts/resolve?url=${encodeURIComponent(url)}`) }


export interface LiveChannelResult { status: 'LIVE_CONFIRMED' | 'NO_LIVE_FOUND' | 'NO_EMBEDDABLE_LIVE' | 'CHANNEL_NOT_FOUND'; checked_at: string; channel: string; live_page_url: string; broadcast: ResolvedBroadcast | null }
export function discoverChannelLive(channelId: string): Promise<LiveChannelResult> { return get(`/broadcasts/channels/${encodeURIComponent(channelId)}/live`) }


export interface SharedBroadcastPreset { channel_id: string; watch_url: string; updated_at: string | null }
export interface SharedBroadcastPresets { presets: SharedBroadcastPreset[]; storage: 'SHARED_DATABASE' }
export function getSharedBroadcastPresets(): Promise<SharedBroadcastPresets> { return get('/broadcasts/presets') }
export async function publishSharedBroadcastPreset(channelId: string, url: string): Promise<{ preset: SharedBroadcastPreset }> {
  const response = await fetch(`${API_BASE_URL}/broadcasts/presets/${encodeURIComponent(channelId)}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ url })
  })
  if (!response.ok) throw new Error(`Shared channel save failed (${response.status})`)
  return response.json()
}
export async function deleteSharedBroadcastPreset(channelId: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/broadcasts/presets/${encodeURIComponent(channelId)}`, {
    method: 'DELETE', headers: authHeaders()
  })
  if (!response.ok) throw new Error(`Shared channel removal failed (${response.status})`)
}


export interface AtlasPoint { snapshot_district?: string; snapshot_icd_id?: string; id: string; type: 'traffic'|'alpr'; name: string; lat: number; lon: number; source: string; source_url: string; viewer_url: string | null; access: string; manufacturer: string | null; confidence: string; retrieved_at: string }
export interface AtlasSource { type: string; status: string; count: number; viewer_url?: string }
export interface AtlasResponse { locations: AtlasPoint[]; sources: AtlasSource[]; retrieved_at: string; coverage: string; disclaimer: string }
export function getCameraAtlas(traffic=true, alpr=true): Promise<AtlasResponse> { return get(`/camera-atlas/locations?traffic=${traffic}&alpr=${alpr}`) }

export async function fetchOfficialCameraSnapshot(district: string, icdId: string): Promise<Blob> {
  const response = await fetch(`${API_BASE_URL}/camera-atlas/snapshot/${encodeURIComponent(district)}/${encodeURIComponent(icdId)}`,
    { headers: authHeaders() })
  if (!response.ok) throw new Error(`TxDOT still unavailable (${response.status})`)
  const blob = await response.blob()
  if (!blob.type.includes('image/jpeg')) throw new Error('Camera did not return a JPEG image')
  return blob
}


export interface VigilanceSignalObservation {
  id: number; label: string; source_id: string; source_reference: string | null
  observed_at: string; retrieved_at: string; verification_state: string
  freshness_state: string; severity: string | null; distance_km: number
}
export interface VigilanceSignalEvent {
  event_type: string; date: string; grouping_method: string; grouping_disclaimer: string
  observation_ids: number[]; sources: string[]; nearest_km: number
  observations: VigilanceSignalObservation[]
  signal_brief: {known: string[]; unknown: string[]; suggested_checks: string[]; source_observation_ids: number[]; method: string}
}
export interface VigilanceResponse {
  zone: {lat: number; lon: number; radius_km: number; saved: boolean}
  retrieved_at: string; scanned: number; events: VigilanceSignalEvent[]; truncated: boolean; disclaimer: string
}
export function getVigilanceSignals(lat: number, lon: number, radiusKm: number): Promise<VigilanceResponse> {
  const query = new URLSearchParams({lat: String(lat), lon: String(lon), radius_km: String(radiusKm)})
  return get(`/vigilance/signals?${query.toString()}`)
}

export interface FaaAirportEvent {
  airport: string; event_type: string; event_id: string | null; reason: string
  start_time: string | null; end_time: string | null; updated_at: string | null; source_url: string
}
export interface FaaEventsResponse {
  status: 'OK' | 'STALE' | 'UNAVAILABLE'; checked_at: string; last_success_at?: string | null
  source_url: string; provider: string; disclaimer: string; airports: string[]
  all_airport_event_count: number; events: FaaAirportEvent[]
}
export function getFaaAirportEvents(airports = 'DFW,DAL,AUS'): Promise<FaaEventsResponse> {
  return get(`/aviation/faa-events?airports=${encodeURIComponent(airports)}`)
}
