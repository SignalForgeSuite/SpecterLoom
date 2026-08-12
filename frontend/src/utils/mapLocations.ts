import type { Entity, Relationship } from '../api'

export interface LocationMarker { entity: Entity; latitude: number; longitude: number; related: Entity[] }
const CONTEXT_TYPES = new Set<Entity['entity_type']>(['BUSINESS', 'ADDRESS', 'PLACE', 'IMAGE'])

export function locationMarkers(entities: Entity[], relationships: Relationship[]): LocationMarker[] {
  const byId = new Map(entities.map((entity) => [entity.id, entity]))
  return entities.flatMap((entity) => {
    if (entity.entity_type !== 'LOCATION') return []
    let facts: { latitude?: unknown; longitude?: unknown }
    try { facts = entity.attributes ? JSON.parse(entity.attributes) as typeof facts : {} } catch { return [] }
    const latitude = typeof facts.latitude === 'number' ? facts.latitude : Number(facts.latitude)
    const longitude = typeof facts.longitude === 'number' ? facts.longitude : Number(facts.longitude)
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
      console.warn(`Skipping LOCATION entity ${entity.id}: invalid coordinates`)
      return []
    }
    const relatedIds = new Set<number>()
    relationships.forEach((relationship) => {
      if (relationship.source_entity_id === entity.id) relatedIds.add(relationship.target_entity_id)
      if (relationship.target_entity_id === entity.id) relatedIds.add(relationship.source_entity_id)
    })
    const related = [...relatedIds].map((id) => byId.get(id)).filter((item): item is Entity => Boolean(item && CONTEXT_TYPES.has(item.entity_type)))
    return [{ entity, latitude, longitude, related }]
  })
}
