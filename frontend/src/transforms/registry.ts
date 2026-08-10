import type { EntityType } from '../api'

export type TransformId = 'dns' | 'rdap'

export interface TransformDefinition {
  id: TransformId
  label: string
  allowedEntityTypes: readonly EntityType[]
  description: string
  apiAction: 'dns' | 'rdap'
}

export const TRANSFORM_REGISTRY: readonly TransformDefinition[] = [
  { id: 'dns', label: 'DNS', allowedEntityTypes: ['DOMAIN', 'HOST'], description: 'Resolve infrastructure records.', apiAction: 'dns' },
  { id: 'rdap', label: 'RDAP', allowedEntityTypes: ['DOMAIN', 'IP'], description: 'Retrieve registration and network ownership data.', apiAction: 'rdap' },
]

export function transformsForEntityType(entityType: EntityType): readonly TransformDefinition[] {
  return TRANSFORM_REGISTRY.filter((transform) => transform.allowedEntityTypes.includes(entityType))
}

export function getValidTransform(transformId: TransformId, entityType: EntityType): TransformDefinition | undefined {
  return transformsForEntityType(entityType).find((transform) => transform.id === transformId)
}
