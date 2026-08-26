export type TrackStatus = 'LIVE' | 'RECENT' | 'STALE' | 'LOST'
export type VisualMode = 'SOURCE' | 'INTERPOLATED' | 'ESTIMATED'
export interface MobilityFix { entity_type: 'AIRCRAFT' | 'VESSEL' | 'SATELLITE'; source_id: string; source_record_id: string; external_id: string; callsign: string | null; icao24: string | null; latitude: number; longitude: number; altitude: number | null; heading: number | null; ground_speed: number | null; vertical_rate: number | null; squawk: string | null; on_ground: boolean | null; source_timestamp: string; received_at: string; freshness_state: string; verification_state: string; source_name: string; source_url: string; provider: string }
export interface VisualPosition { latitude: number; longitude: number; altitude: number | null; mode: VisualMode; at: number }
export interface MobilityTrack { id: string; latestSourceFix: MobilityFix; previousSourceFix: MobilityFix | null; history: readonly MobilityFix[]; visualPosition: VisualPosition; status: TrackStatus }
export interface TrackEngineOptions { interpolationMs: number; deadReckoningMs: number; staleMs: number; lostMs: number; historyLimit: number }
const defaults: TrackEngineOptions = { interpolationMs: 12_000, deadReckoningMs: 5_000, staleMs: 45_000, lostMs: 120_000, historyLimit: 8 }
export const normalizeHeading = (value: number | null) => value === null || !Number.isFinite(value) ? null : ((value % 360) + 360) % 360
const longitudeDelta = (from: number, to: number) => ((to - from + 540) % 360) - 180
export class TrackEngine {
  private tracks = new Map<string, MobilityTrack>(); readonly options: TrackEngineOptions
  constructor(options: Partial<TrackEngineOptions> = {}) { this.options = { ...defaults, ...options } }
  ingest(fixes: readonly MobilityFix[], now = Date.now()): readonly MobilityTrack[] {
    for (const input of fixes) {
      if (![input.latitude, input.longitude].every(Number.isFinite) || Math.abs(input.latitude) > 90 || Math.abs(input.longitude) > 180) continue
      const fix = { ...input, heading: normalizeHeading(input.heading) }; const id = `${fix.source_id}:${fix.external_id}`; const current = this.tracks.get(id)
      if (current && Date.parse(fix.source_timestamp) < Date.parse(current.latestSourceFix.source_timestamp)) continue
      const history = [...(current?.history ?? []), fix].slice(-this.options.historyLimit)
      this.tracks.set(id, { id, latestSourceFix: fix, previousSourceFix: current?.latestSourceFix ?? null, history, visualPosition: { latitude: fix.latitude, longitude: fix.longitude, altitude: fix.altitude, mode: 'SOURCE', at: now }, status: 'LIVE' })
    } return this.update(now)
  }
  update(now = Date.now()): readonly MobilityTrack[] {
    for (const [id, track] of this.tracks) {
      const age = Math.max(0, now - Date.parse(track.latestSourceFix.source_timestamp)); const elapsed = Math.max(0, now - Date.parse(track.latestSourceFix.received_at))
      if (age >= this.options.lostMs) { this.tracks.set(id, { ...track, status: 'LOST', visualPosition: { latitude: track.latestSourceFix.latitude, longitude: track.latestSourceFix.longitude, altitude: track.latestSourceFix.altitude, mode: 'SOURCE', at: now } }); continue }
      if (age >= this.options.staleMs) { this.tracks.set(id, { ...track, status: 'STALE', visualPosition: { latitude: track.latestSourceFix.latitude, longitude: track.latestSourceFix.longitude, altitude: track.latestSourceFix.altitude, mode: 'SOURCE', at: now } }); continue }
      let visual: VisualPosition = { latitude: track.latestSourceFix.latitude, longitude: track.latestSourceFix.longitude, altitude: track.latestSourceFix.altitude, mode: 'SOURCE', at: now }; const previous = track.previousSourceFix
      if (previous && elapsed < this.options.interpolationMs) { const ratio = Math.min(1, elapsed / this.options.interpolationMs); visual = { latitude: previous.latitude + (track.latestSourceFix.latitude - previous.latitude) * ratio, longitude: previous.longitude + longitudeDelta(previous.longitude, track.latestSourceFix.longitude) * ratio, altitude: previous.altitude !== null && track.latestSourceFix.altitude !== null ? previous.altitude + (track.latestSourceFix.altitude - previous.altitude) * ratio : track.latestSourceFix.altitude, mode: ratio < 1 ? 'INTERPOLATED' : 'SOURCE', at: now } }
      else if (elapsed < this.options.interpolationMs + this.options.deadReckoningMs && track.latestSourceFix.heading !== null && track.latestSourceFix.ground_speed !== null) { const seconds = Math.max(0, elapsed - this.options.interpolationMs) / 1000; const distance = track.latestSourceFix.ground_speed * seconds; const heading = track.latestSourceFix.heading * Math.PI / 180; visual = { latitude: track.latestSourceFix.latitude + distance * Math.cos(heading) / 111_320, longitude: track.latestSourceFix.longitude + distance * Math.sin(heading) / Math.max(1, 111_320 * Math.cos(track.latestSourceFix.latitude * Math.PI / 180)), altitude: track.latestSourceFix.altitude !== null && track.latestSourceFix.vertical_rate !== null ? track.latestSourceFix.altitude + track.latestSourceFix.vertical_rate * seconds : track.latestSourceFix.altitude, mode: 'ESTIMATED', at: now } }
      this.tracks.set(id, { ...track, visualPosition: visual, status: age <= 30_000 ? 'LIVE' : 'RECENT' })
    } return this.snapshot()
  }
  snapshot(): readonly MobilityTrack[] { return [...this.tracks.values()] }
  removeLost() { for (const [id, track] of this.tracks) if (track.status === 'LOST') this.tracks.delete(id) }
  clear() { this.tracks.clear() }
  needsAnimation(now = Date.now()) { return [...this.tracks.values()].some(track => track.status === 'LIVE' && now - Date.parse(track.latestSourceFix.received_at) < this.options.interpolationMs + this.options.deadReckoningMs) }
}
