export type GeoProviderId = 'open-map' | 'satellite' | 'google-photorealistic-3d'
export type GeoProviderHealth = 'READY' | 'DEGRADED' | 'UNAVAILABLE'
export interface GeoProvider { id: GeoProviderId; label: string; kind: 'RASTER_2D' | 'TILES_3D'; tileUrl?: (zoom: number, x: number, y: number) => string; attribution: string; attributionUrl: string; credentialsRequired: boolean; billable: boolean; selectable: boolean; unavailableReason?: string; fallbackId: GeoProviderId | null }
export interface GeoProviderStatus { provider: GeoProvider; health: GeoProviderHealth; reason: string | null }
export const GEO_PROVIDER_STORAGE_KEY = 'specterloom.monitor.geo-provider'
export const GEO_PROVIDERS: readonly GeoProvider[] = [
  { id: 'open-map', label: 'OPEN MAP', kind: 'RASTER_2D', tileUrl: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`, attribution: '© OpenStreetMap contributors', attributionUrl: 'https://www.openstreetmap.org/copyright', credentialsRequired: false, billable: false, selectable: true, fallbackId: null },
  { id: 'satellite', label: 'SATELLITE', kind: 'RASTER_2D', tileUrl: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`, attribution: 'Tiles © Esri — source attribution shown by Esri service', attributionUrl: 'https://www.esri.com/en-us/legal/terms/full-master-agreement', credentialsRequired: false, billable: false, selectable: true, fallbackId: 'open-map' },
  { id: 'google-photorealistic-3d', label: 'PHOTOREALISTIC 3D', kind: 'TILES_3D', attribution: '© Google', attributionUrl: 'https://developers.google.com/maps/documentation/tile/policies', credentialsRequired: true, billable: true, selectable: false, unavailableReason: 'CREDENTIALS REQUIRED · BILLING AND 3D RENDERER REQUIRED', fallbackId: 'open-map' },
]
export class GeoProviderManager {
  private activeId: GeoProviderId
  private statuses = new Map<GeoProviderId, GeoProviderStatus>()
  private listeners = new Set<(status: GeoProviderStatus) => void>()
  constructor(private storage?: Pick<Storage, 'getItem' | 'setItem'>) {
    const saved = storage?.getItem(GEO_PROVIDER_STORAGE_KEY) as GeoProviderId | null
    this.activeId = GEO_PROVIDERS.some(p => p.id === saved && p.selectable) ? saved! : 'open-map'
    GEO_PROVIDERS.forEach(provider => this.statuses.set(provider.id, { provider, health: provider.selectable ? 'READY' : 'UNAVAILABLE', reason: provider.unavailableReason ?? null }))
  }
  list() { return GEO_PROVIDERS.map(provider => this.statuses.get(provider.id)!) }
  active() { return this.statuses.get(this.activeId)! }
  subscribe(listener: (status: GeoProviderStatus) => void) { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  switchTo(id: GeoProviderId) { const status = this.statuses.get(id); if (!status || !status.provider.selectable || status.health === 'UNAVAILABLE' || id === this.activeId) return this.active(); this.activeId = id; this.persistAndEmit(); return status }
  reportFailure(id: GeoProviderId, reason = 'Provider tiles unavailable') { const status = this.statuses.get(id); if (!status || status.health === 'DEGRADED') return this.active(); this.statuses.set(id, { ...status, health: 'DEGRADED', reason }); if (this.activeId === id && status.provider.fallbackId) this.activeId = status.provider.fallbackId; this.persistAndEmit(); return this.active() }
  cleanup() { this.listeners.clear() }
  private persistAndEmit() { this.storage?.setItem(GEO_PROVIDER_STORAGE_KEY, this.activeId); const active = this.active(); this.listeners.forEach(listener => listener(active)) }
}
