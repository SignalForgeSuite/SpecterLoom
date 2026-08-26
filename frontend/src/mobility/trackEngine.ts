export type TrackStatus = 'LIVE' | 'RECENT' | 'STALE' | 'LOST'
export type VisualMode = 'SOURCE' | 'INTERPOLATED' | 'ESTIMATED'
export interface MobilityFix { entity_type: 'AIRCRAFT' | 'VESSEL' | 'SATELLITE'; source_id: string; source_record_id: string; external_id: string; callsign: string | null; icao24: string | null; latitude: number; longitude: number; altitude: number | null; heading: number | null; ground_speed: number | null; vertical_rate: number | null; squawk: string | null; on_ground: boolean | null; source_timestamp: string; received_at: string; freshness_state: string; verification_state: string; source_name: string; source_url: string; provider: string }
export interface VisualPosition { latitude: number; longitude: number; altitude: number | null; mode: VisualMode; at: number }
export interface MobilityTrack { id: string; latestSourceFix: MobilityFix; previousSourceFix: MobilityFix | null; history: readonly MobilityFix[]; visualPosition: VisualPosition; status: TrackStatus }
export interface TrackEngineOptions { interpolationMs: number; deadReckoningMs: number; staleMs: number; lostMs: number; historyLimit: number; historyMaxAgeMs: number }

const defaults: TrackEngineOptions = { interpolationMs: 12_000, deadReckoningMs: 5_000, staleMs: 45_000, lostMs: 120_000, historyLimit: 8, historyMaxAgeMs: 180_000 }
export const normalizeHeading = (value: number | null) => value === null || !Number.isFinite(value) ? null : ((value % 360) + 360) % 360
const longitudeDelta = (from: number, to: number) => ((to - from + 540) % 360) - 180
const wrapLongitude = (value: number) => ((value + 540) % 360) - 180
const validTime = (value: string) => Number.isFinite(Date.parse(value))

/** Provider-neutral, source-stable identity. Provider changes must not fork a physical track. */
export const canonicalTrackId = (fix: MobilityFix) => `${fix.entity_type.toLowerCase()}:${fix.external_id.trim().toLowerCase()}`

const finiteOptional = (value: unknown) => value === null || (typeof value === 'number' && Number.isFinite(value))
/** Validate provider data at the browser trust boundary. Invalid records are dropped independently. */
export function isMobilityFix(value: unknown): value is MobilityFix {
  if (!value || typeof value !== 'object') return false
  const fix = value as Record<string, unknown>
  return fix.entity_type === 'AIRCRAFT'
    && typeof fix.external_id === 'string' && fix.external_id.trim().length > 0
    && typeof fix.source_id === 'string' && fix.source_id.length > 0
    && typeof fix.source_record_id === 'string' && fix.source_record_id.length > 0
    && typeof fix.provider === 'string' && fix.provider.length > 0
    && typeof fix.source_timestamp === 'string' && validTime(fix.source_timestamp)
    && typeof fix.received_at === 'string' && validTime(fix.received_at)
    && typeof fix.latitude === 'number' && Number.isFinite(fix.latitude) && Math.abs(fix.latitude) <= 90
    && typeof fix.longitude === 'number' && Number.isFinite(fix.longitude) && Math.abs(fix.longitude) <= 180
    && finiteOptional(fix.altitude) && finiteOptional(fix.heading) && finiteOptional(fix.ground_speed)
}

export function validMobilityFixes(values: unknown): MobilityFix[] {
  return Array.isArray(values) ? values.filter(isMobilityFix) : []
}

export class TrackEngine {
  private tracks = new Map<string, MobilityTrack>()
  readonly options: TrackEngineOptions
  constructor(options: Partial<TrackEngineOptions> = {}) { this.options = { ...defaults, ...options } }

  ingest(fixes: readonly MobilityFix[], now = Date.now()): readonly MobilityTrack[] {
    for (const input of fixes) {
      if (!isMobilityFix(input)) continue
      if (![input.latitude, input.longitude].every(Number.isFinite) || Math.abs(input.latitude) > 90 || Math.abs(input.longitude) > 180) continue
      const fix = { ...input, external_id: input.external_id.trim().toLowerCase(), heading: normalizeHeading(input.heading) }
      const id = canonicalTrackId(fix); const current = this.tracks.get(id)
      const fixTime = Date.parse(fix.source_timestamp); const currentTime = current ? Date.parse(current.latestSourceFix.source_timestamp) : -Infinity
      if (fixTime < currentTime) continue
      if (current && fix.source_record_id === current.latestSourceFix.source_record_id) continue
      const cutoff = fixTime - this.options.historyMaxAgeMs
      const history = [...(current?.history ?? []), fix].filter(item => Date.parse(item.source_timestamp) >= cutoff).slice(-this.options.historyLimit)
      this.tracks.set(id, { id, latestSourceFix: fix, previousSourceFix: current?.latestSourceFix ?? null, history, visualPosition: { latitude: fix.latitude, longitude: fix.longitude, altitude: fix.altitude, mode: 'SOURCE', at: now }, status: 'LIVE' })
    }
    return this.update(now)
  }

  update(now = Date.now()): readonly MobilityTrack[] {
    for (const [id, track] of this.tracks) {
      const sourceAge = Math.max(0, now - Date.parse(track.latestSourceFix.source_timestamp))
      const receivedAge = Math.max(0, now - Date.parse(track.latestSourceFix.received_at))
      if (sourceAge >= this.options.lostMs) { this.freeze(id, track, 'LOST', now); continue }
      if (sourceAge >= this.options.staleMs) { this.freeze(id, track, 'STALE', now); continue }
      let visual: VisualPosition = { latitude: track.latestSourceFix.latitude, longitude: track.latestSourceFix.longitude, altitude: track.latestSourceFix.altitude, mode: 'SOURCE', at: now }
      const previous = track.previousSourceFix
      const sourceInterval = previous ? Math.max(0, Date.parse(track.latestSourceFix.source_timestamp) - Date.parse(previous.source_timestamp)) : 0
      const interpolationWindow = previous ? Math.min(this.options.interpolationMs, sourceInterval) : 0
      if (previous && interpolationWindow > 0 && receivedAge < interpolationWindow) {
        const ratio = Math.min(1, receivedAge / interpolationWindow)
        visual = { latitude: previous.latitude + (track.latestSourceFix.latitude - previous.latitude) * ratio, longitude: wrapLongitude(previous.longitude + longitudeDelta(previous.longitude, track.latestSourceFix.longitude) * ratio), altitude: previous.altitude !== null && track.latestSourceFix.altitude !== null ? previous.altitude + (track.latestSourceFix.altitude - previous.altitude) * ratio : track.latestSourceFix.altitude, mode: ratio < 1 ? 'INTERPOLATED' : 'SOURCE', at: now }
      } else if (receivedAge < interpolationWindow + this.options.deadReckoningMs && track.latestSourceFix.heading !== null && track.latestSourceFix.ground_speed !== null) {
        const seconds = Math.max(0, receivedAge - interpolationWindow) / 1000
        const distance = track.latestSourceFix.ground_speed * seconds; const heading = track.latestSourceFix.heading * Math.PI / 180
        visual = { latitude: Math.max(-90, Math.min(90, track.latestSourceFix.latitude + distance * Math.cos(heading) / 111_320)), longitude: wrapLongitude(track.latestSourceFix.longitude + distance * Math.sin(heading) / Math.max(1, 111_320 * Math.cos(track.latestSourceFix.latitude * Math.PI / 180))), altitude: track.latestSourceFix.altitude !== null && track.latestSourceFix.vertical_rate !== null ? track.latestSourceFix.altitude + track.latestSourceFix.vertical_rate * seconds : track.latestSourceFix.altitude, mode: seconds > 0 ? 'ESTIMATED' : 'SOURCE', at: now }
      }
      this.tracks.set(id, { ...track, visualPosition: visual, status: sourceAge <= 30_000 ? 'LIVE' : 'RECENT' })
    }
    return this.snapshot()
  }

  private freeze(id: string, track: MobilityTrack, status: 'STALE' | 'LOST', now: number) { this.tracks.set(id, { ...track, status, visualPosition: { latitude: track.latestSourceFix.latitude, longitude: track.latestSourceFix.longitude, altitude: track.latestSourceFix.altitude, mode: 'SOURCE', at: now } }) }
  snapshot(): readonly MobilityTrack[] { return [...this.tracks.values()] }
  removeLost() { for (const [id, track] of this.tracks) if (track.status === 'LOST') this.tracks.delete(id) }
  clear() { this.tracks.clear() }
  needsAnimation(now = Date.now()) { return [...this.tracks.values()].some(track => track.status === 'LIVE' && now - Date.parse(track.latestSourceFix.received_at) < Math.min(this.options.interpolationMs, track.previousSourceFix ? Math.max(0, Date.parse(track.latestSourceFix.source_timestamp) - Date.parse(track.previousSourceFix.source_timestamp)) : 0) + this.options.deadReckoningMs) }
}
