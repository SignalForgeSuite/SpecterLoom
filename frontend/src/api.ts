export const API_BASE_URL = 'http://127.0.0.1:8000'

export type TransformStatus = 'READY' | 'RUNNING' | 'SUCCESS' | 'ERROR'

export interface Investigation { id: number; name: string; target: string; status: string; created_at: string; updated_at: string }
export type EntityType = 'IMAGE' | 'PERSON' | 'EMAIL' | 'PHONE' | 'USERNAME' | 'DOMAIN' | 'IP' | 'HOST' | 'DNS_RECORD' | 'SOURCE' | 'NETWORK' | 'ASN' | 'ORGANIZATION' | 'REGISTRAR' | 'CERTIFICATE' | 'BUSINESS' | 'ADDRESS' | 'LOCATION' | 'PLACE'
export interface Entity { id: number; investigation_id: number; entity_type: EntityType; value: string; normalized_value: string; attributes: string | null; created_at: string }
export interface Relationship { id: number; investigation_id: number; source_entity_id: number; target_entity_id: number; relationship_type: string; created_at: string }
export interface Evidence { id: number; investigation_id: number; evidence_class: string; source_name: string; transform_name: string; raw_data: string; sha256: string; created_at: string }
export interface TransformResult { investigation_id: number; transform: string; target: string; entities: Entity[]; relationships: Relationship[]; evidence: Evidence[] }
export interface InvestigationDetail { investigation: Investigation; entities: Entity[]; relationships: Relationship[]; evidence: Evidence[] }
export interface ImageIngestResult { investigation_id: number; entity: Entity; evidence: Evidence; relationships: Relationship[]; facts: Record<string, unknown>; reused: boolean }

class ApiError extends Error {
  constructor(message: string, readonly status?: number) { super(message); this.name = 'ApiError' }
}

async function post<T>(path: string, body: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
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
  try { response = await fetch(`${API_BASE_URL}${path}`) }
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

export async function listInvestigations(): Promise<Investigation[]> {
  try { return await get('/investigations') }
  catch (error) {
    if (error instanceof ApiError && error.message !== 'Backend unavailable') throw new Error(`Investigation history failed: ${error.message}`)
    throw error
  }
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

export async function uploadInvestigationImage(id: number, file: File): Promise<ImageIngestResult> {
  const form = new FormData()
  form.append('file', file)
  let response: Response
  try { response = await fetch(`${API_BASE_URL}/investigations/${id}/images`, { method: 'POST', body: form }) }
  catch { throw new ApiError('Backend unavailable') }
  if (!response.ok) {
    let detail = `Image upload failed (${response.status})`
    try { detail = (await response.json() as { detail?: string }).detail ?? detail } catch { /* retain status */ }
    throw new ApiError(detail, response.status)
  }
  return response.json() as Promise<ImageIngestResult>
}
