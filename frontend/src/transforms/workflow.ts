import { executeCtTransform, executeDnsTransform, executeEmailDomainTransform, executeGeocodeTransform, executeRdapTransform, getInvestigation, type Entity, type InvestigationDetail } from '../api'
import { getValidTransform, type TransformId } from './registry'

export interface TransformWorkflowDependencies {
  dns: typeof executeDnsTransform
  rdap: typeof executeRdapTransform
  ct: typeof executeCtTransform
  geocode: typeof executeGeocodeTransform
  emailDomain: typeof executeEmailDomainTransform
  reload: typeof getInvestigation
}

const defaultDependencies: TransformWorkflowDependencies = { dns: executeDnsTransform, rdap: executeRdapTransform, ct: executeCtTransform, geocode: executeGeocodeTransform, emailDomain: executeEmailDomainTransform, reload: getInvestigation }

export async function executeEntityTransform(
  investigationId: number | null,
  entity: Entity | null,
  transformId: TransformId,
  dependencies: TransformWorkflowDependencies = defaultDependencies,
): Promise<InvestigationDetail> {
  if (investigationId === null) throw new Error('Investigation unavailable')
  if (entity === null) throw new Error('Entity no longer exists')
  if (entity.investigation_id !== investigationId) throw new Error('Entity no longer exists in active investigation')

  const transform = getValidTransform(transformId, entity.entity_type)
  if (!transform) throw new Error('Transform unsupported for this entity type')

  if (transform.apiAction === 'dns') await dependencies.dns(investigationId, entity.value, entity.id)
  else if (transform.apiAction === 'rdap') await dependencies.rdap(investigationId, entity.id)
  else if (transform.apiAction === 'ct') await dependencies.ct(investigationId, entity.id)
  else if (transform.apiAction === 'geocode') await dependencies.geocode(investigationId, entity.id)
  else await dependencies.emailDomain(investigationId, entity.id)

  return dependencies.reload(investigationId)
}
