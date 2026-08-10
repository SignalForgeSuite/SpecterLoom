import type { EntityType } from '../api'

export type TransformId = 'dns' | 'rdap' | 'ct' | 'geocode' | 'email-domain'

export interface TransformDefinition {
  id: TransformId
  label: string
  allowedEntityTypes: readonly EntityType[]
  description: string
  apiAction: TransformId
}

export const TRANSFORM_REGISTRY: readonly TransformDefinition[] = [
  { id: 'dns', label: 'DNS', allowedEntityTypes: ['DOMAIN', 'HOST'], description: 'Resolve infrastructure records.', apiAction: 'dns' },
  { id: 'rdap', label: 'RDAP', allowedEntityTypes: ['DOMAIN', 'IP'], description: 'Retrieve registration and network ownership data.', apiAction: 'rdap' },
  { id: 'ct', label: 'CT', allowedEntityTypes: ['DOMAIN'], description: 'Discover certificate-backed hosts from public CT records.', apiAction: 'ct' },
  { id: 'geocode', label: 'GEOCODE', allowedEntityTypes: ['BUSINESS', 'ADDRESS', 'PLACE'], description: 'Resolve strong public OpenStreetMap place matches.', apiAction: 'geocode' },
  { id: 'email-domain', label: 'DOMAIN EXTRACTION', allowedEntityTypes: ['EMAIL'], description: 'Extract the validated domain encoded in this email address.', apiAction: 'email-domain' },
]

export function transformsForEntityType(entityType: EntityType): readonly TransformDefinition[] {
  return TRANSFORM_REGISTRY.filter((transform) => transform.allowedEntityTypes.includes(entityType))
}

export function getValidTransform(transformId: TransformId, entityType: EntityType): TransformDefinition | undefined {
  return transformsForEntityType(entityType).find((transform) => transform.id === transformId)
}
