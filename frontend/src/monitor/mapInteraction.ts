import type { EventObservation } from '../core/contracts'

export type MapSelectionTarget = 'OBSERVATION' | 'AIRCRAFT'

export interface MapMarker {
  key: string
  items: EventObservation[]
  left: number
  top: number
}

export function selectionTarget(item: EventObservation): MapSelectionTarget {
  return item.event_type === 'AIRCRAFT_TRACK' && item.entity_type === 'AIRCRAFT' ? 'AIRCRAFT' : 'OBSERVATION'
}

export function isFirmsCluster(marker: Pick<MapMarker, 'items'>): boolean {
  return marker.items.length > 1 && marker.items.every(item => item.event_type === 'THERMAL_DETECTION')
}

export function clusterCenter(items: readonly EventObservation[]): { latitude: number; longitude: number } | null {
  const located = items.filter((item): item is EventObservation & { latitude: number; longitude: number } => Number.isFinite(item.latitude) && Number.isFinite(item.longitude))
  if (!located.length) return null
  const latitude = located.reduce((sum, item) => sum + item.latitude, 0) / located.length
  const sin = located.reduce((sum, item) => sum + Math.sin(item.longitude * Math.PI / 180), 0)
  const cos = located.reduce((sum, item) => sum + Math.cos(item.longitude * Math.PI / 180), 0)
  return { latitude, longitude: Math.atan2(sin, cos) * 180 / Math.PI }
}

export function markerTooltip(marker: Pick<MapMarker, 'items'>): string {
  return isFirmsCluster(marker) ? `${marker.items.length} observations in this cluster · Click to zoom` : marker.items[0]?.label ?? 'Observation'
}
