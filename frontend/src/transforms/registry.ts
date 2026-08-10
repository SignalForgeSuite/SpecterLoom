import type { EntityType } from '../api'

export type TransformId = 'dns' | 'rdap' | 'ct'

export interface TransformDefinition {
  id: TransformId
  label: string
  allowedEntityTypes: readonly EntityType[]
  description: string
  apiAction: 'dns' | 'rdap' | 'ct'
}

export const TRANSFORM_REGISTRY: readonly TransformDefinition[] = [
  { id: 'dns', label: 'DNS', allowedEntityTypes: ['DOMAIN', 'HOST'], description: 'Resolve infrastructure records.', apiAction: 'dns' },
  { id: 'rdap', label: 'RDAP', allowedEntityTypes: ['DOMAIN', 'IP'], description: 'Retrieve registration and network ownership data.', apiAction: 'rdap' },
  { id: 'ct', label: 'CT', allowedEntityTypes: ['DOMAIN'], description: 'Discover certificate-backed hosts from public CT records.', apiAction: 'ct' },
]

export function transformsForEntityType(entityType: EntityType): readonly TransformDefinition[] {
  return TRANSFORM_REGISTRY.filter((transform) => transform.allowedEntityTypes.includes(entityType))
}

export function getValidTransform(transformId: TransformId, entityType: EntityType): TransformDefinition | undefined {
  return transformsForEntityType(entityType).find((transform) => transform.id === transformId)
}
