import type { Entity, EntityType } from '../api'
import type cytoscape from 'cytoscape'

export interface EntityVisual {
  label: EntityType
  color: string
  shape2D: cytoscape.Css.NodeShape
  legendSymbol: string
  size3D: number
}

export const ENTITY_TYPES: readonly EntityType[] = [
  'DOMAIN', 'IP', 'HOST', 'DNS_RECORD', 'NETWORK', 'ASN', 'ORGANIZATION',
  'REGISTRAR', 'CERTIFICATE', 'BUSINESS', 'ADDRESS', 'LOCATION', 'PLACE',
  'PERSON', 'EMAIL', 'PHONE', 'USERNAME', 'IMAGE', 'SOURCE',
]

export const ENTITY_VISUALS: Record<EntityType, EntityVisual> = {
  DOMAIN: { label: 'DOMAIN', color: '#e11d48', shape2D: 'diamond', legendSymbol: '◆', size3D: 7 },
  IP: { label: 'IP', color: '#38bdf8', shape2D: 'ellipse', legendSymbol: '●', size3D: 4 },
  HOST: { label: 'HOST', color: '#14b8a6', shape2D: 'round-rectangle', legendSymbol: '■', size3D: 4 },
  DNS_RECORD: { label: 'DNS_RECORD', color: '#a78bfa', shape2D: 'hexagon', legendSymbol: '⬢', size3D: 2.5 },
  NETWORK: { label: 'NETWORK', color: '#0ea5e9', shape2D: 'round-hexagon', legendSymbol: '⬢', size3D: 5 },
  ASN: { label: 'ASN', color: '#3b82f6', shape2D: 'hexagon', legendSymbol: '⬢', size3D: 4.5 },
  ORGANIZATION: { label: 'ORGANIZATION', color: '#facc15', shape2D: 'round-rectangle', legendSymbol: '■', size3D: 5.5 },
  REGISTRAR: { label: 'REGISTRAR', color: '#c084fc', shape2D: 'tag', legendSymbol: '◆', size3D: 4 },
  CERTIFICATE: { label: 'CERTIFICATE', color: '#f59e0b', shape2D: 'tag', legendSymbol: '◆', size3D: 3 },
  BUSINESS: { label: 'BUSINESS', color: '#f59e0b', shape2D: 'round-hexagon', legendSymbol: '⬢', size3D: 6 },
  ADDRESS: { label: 'ADDRESS', color: '#d6a34a', shape2D: 'rectangle', legendSymbol: '■', size3D: 4 },
  LOCATION: { label: 'LOCATION', color: '#22c55e', shape2D: 'star', legendSymbol: '★', size3D: 5 },
  PLACE: { label: 'PLACE', color: '#10b981', shape2D: 'pentagon', legendSymbol: '⬟', size3D: 5 },
  PERSON: { label: 'PERSON', color: '#facc15', shape2D: 'ellipse', legendSymbol: '●', size3D: 5.5 },
  EMAIL: { label: 'EMAIL', color: '#2dd4bf', shape2D: 'round-rectangle', legendSymbol: '■', size3D: 4 },
  PHONE: { label: 'PHONE', color: '#e879f9', shape2D: 'rectangle', legendSymbol: '■', size3D: 4 },
  USERNAME: { label: 'USERNAME', color: '#8b5cf6', shape2D: 'hexagon', legendSymbol: '⬢', size3D: 4 },
  IMAGE: { label: 'IMAGE', color: '#f43f5e', shape2D: 'round-rectangle', legendSymbol: '■', size3D: 7 },
  SOURCE: { label: 'SOURCE', color: '#94a3b8', shape2D: 'ellipse', legendSymbol: '●', size3D: 4 },
}

export function fullEntityLabel(entity: Entity): string {
  if (entity.entity_type !== 'IMAGE' || !entity.attributes) return entity.value
  try { return (JSON.parse(entity.attributes) as { original_filename?: string }).original_filename ?? entity.value }
  catch { return entity.value }
}

export function compactEntityLabel(entity: Entity, maximum = 34): string {
  const value = fullEntityLabel(entity)
  if (value.length <= maximum) return value
  return `${value.slice(0, maximum - 1).trimEnd()}…`
}

export function entityTooltip(entity: Entity): string {
  return `${entity.entity_type}\n${fullEntityLabel(entity)}`
}
