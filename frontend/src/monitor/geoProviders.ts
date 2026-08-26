export type GeoProviderId = 'open-map' | 'satellite' | 'google-photorealistic-3d'

export interface GeoProvider {
  id: GeoProviderId
  label: string
  tileUrl: string | null
  attribution: string
  attributionUrl: string | null
  available: boolean
  unavailableReason?: string
}

export interface GeoProviderStatus {
  activeProviderId: GeoProviderId
  requestedProviderId: GeoProviderId
  degradedProviderId: GeoProviderId | null
  message: string | null
}

export const GEO_PROVIDER_STORAGE_KEY = 'specterloom.monitor.geo-provider'
export const GEO_PROVIDER_FAILURE_THRESHOLD = 3

export const GEO_PROVIDERS: readonly GeoProvider[] = [
  { id: 'open-map', label: 'OPEN MAP', tileUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '© OpenStreetMap contributors', attributionUrl: 'https://www.openstreetmap.org/copyright', available: true },
  { id: 'satellite', label: 'SATELLITE', tileUrl: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', attribution: 'Tiles © Esri · Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community', attributionUrl: 'https://www.esri.com/en-us/legal/terms/full-master-agreement', available: true },
  { id: 'google-photorealistic-3d', label: 'GOOGLE PHOTOREALISTIC 3D', tileUrl: null, attribution: 'Google Maps Platform', attributionUrl: null, available: false, unavailableReason: 'Credentials, billing, and a compatible 3D renderer are required.' },
] as const

const providerById = new Map(GEO_PROVIDERS.map(provider => [provider.id, provider]))
const isAvailableProvider = (value: string | null): value is GeoProviderId => Boolean(value && providerById.get(value as GeoProviderId)?.available)

function browserStorage(): Storage | null {
  try { return typeof window === 'undefined' ? null : window.localStorage } catch { return null }
}

function safeStoredProvider(storage: Storage | null): GeoProviderId {
  if (!storage) return 'open-map'
  try { const stored = storage.getItem(GEO_PROVIDER_STORAGE_KEY); return isAvailableProvider(stored) ? stored : 'open-map' } catch { return 'open-map' }
}

export class GeoProviderManager {
  private readonly storage: Storage | null
  private status: GeoProviderStatus
  private listeners = new Set<(status: GeoProviderStatus) => void>()
  private failureCount = 0

  constructor(storage: Storage | null = browserStorage()) {
    this.storage = storage
    const selected = safeStoredProvider(storage)
    this.status = { activeProviderId: selected, requestedProviderId: selected, degradedProviderId: null, message: null }
  }

  getStatus = (): GeoProviderStatus => ({ ...this.status })
  getActiveProvider = (): GeoProvider => providerById.get(this.status.activeProviderId)!
  getProviders = (): readonly GeoProvider[] => GEO_PROVIDERS

  subscribe = (listener: (status: GeoProviderStatus) => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  selectProvider = (id: GeoProviderId): boolean => {
    const provider = providerById.get(id)
    if (!provider?.available) return false
    this.failureCount = 0
    this.status = { activeProviderId: id, requestedProviderId: id, degradedProviderId: null, message: null }
    try { this.storage?.setItem(GEO_PROVIDER_STORAGE_KEY, id) } catch { /* Storage may be unavailable in hardened browser contexts. */ }
    this.emit()
    return true
  }

  reportTileSuccess = (id: GeoProviderId): void => {
    if (id === this.status.activeProviderId) this.failureCount = 0
  }

  reportTileFailure = (id: GeoProviderId): void => {
    if (id !== this.status.activeProviderId) return
    this.failureCount += 1
    if (this.failureCount < GEO_PROVIDER_FAILURE_THRESHOLD) return
    const failedProvider = id
    this.failureCount = 0
    this.status = {
      activeProviderId: 'open-map',
      requestedProviderId: failedProvider,
      degradedProviderId: failedProvider,
      message: failedProvider === 'open-map' ? 'Open Map tiles are degraded. Intelligence overlays remain available.' : `${providerById.get(failedProvider)?.label ?? failedProvider} tiles are degraded. Fell back to Open Map.`,
    }
    this.emit()
  }

  private emit() { const snapshot = this.getStatus(); this.listeners.forEach(listener => listener(snapshot)) }
}

export function geoTileUrl(provider: GeoProvider, zoom: number, x: number, y: number): string {
  if (!provider.tileUrl) return ''
  return provider.tileUrl.replace('{z}', String(zoom)).replace('{x}', String(x)).replace('{y}', String(y))
}
