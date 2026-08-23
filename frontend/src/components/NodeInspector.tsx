import type { Entity, Evidence, Relationship, TransformResult, TransformStatus } from '../api'
import { transformsForEntityType, type TransformId } from '../transforms/registry'
import { formatLocalDateTime } from '../utils/dateTime'

interface Props { selectedEntity: Entity | null; result: TransformResult | null; transformStatus: TransformStatus; transformError: string | null; onRunTransform: (transformId: TransformId) => void }
interface ImageFacts { original_filename?: string; format?: string; mime_type?: string; width?: number; height?: number; byte_size?: number; sha256?: string; perceptual_hash?: string; capture_timestamp?: string; gps?: { latitude?: number; longitude?: number }; exif?: { Make?: string; Model?: string; LensModel?: string; Software?: string } }
interface ContactFacts { domain?: string; e164?: string | null; region?: string | null; number_type?: string | null; handle?: string }
interface Provenance { source?: string; reference?: string; observedAt?: string; preservedAt?: string; observationId?: string; adapter?: string; normalizer?: string; context?: string }

function parseJson<T>(value: string | null | undefined): T | null { try { return value ? JSON.parse(value) as T : null } catch { return null } }
function abbreviatedHash(hash: string): string { return hash.length <= 23 ? hash : `${hash.slice(0, 12)}…${hash.slice(-8)}` }
function formatBytes(bytes: number): string { return bytes < 1024 ? `${bytes} B` : bytes < 1024 ** 2 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 ** 2).toFixed(2)} MB` }
function present(value: unknown): value is string | number { return value !== undefined && value !== null && value !== '' }

function evidenceMatchesEntity(item: Evidence, entity: Entity): boolean {
  const raw = parseJson<Record<string, unknown>>(item.raw_data)
  if (!raw) return false
  if (item.transform_name === 'MonitorObservationPreservation') return raw.external_event_id === entity.normalized_value.split(':').at(-1) || raw.source_id === entity.normalized_value
  if (entity.entity_type === 'IMAGE') return item.transform_name === 'ImageIngest' && `sha256:${raw.sha256 ?? ''}` === entity.value
  if (['PERSON', 'EMAIL', 'PHONE', 'USERNAME'].includes(entity.entity_type)) {
    return item.transform_name === 'PublicContactObservation' && (raw.observed_value === entity.value || raw.normalized_value === entity.normalized_value)
  }
  return false
}

function provenanceFromEvidence(item: Evidence | undefined): Provenance | null {
  if (!item) return null
  const raw = parseJson<Record<string, unknown>>(item.raw_data) ?? {}
  return { source: String(raw.source_name ?? item.source_name ?? ''), reference: present(raw.source_reference) ? String(raw.source_reference) : undefined, observedAt: present(raw.observed_at ?? raw.ingestion_timestamp) ? String(raw.observed_at ?? raw.ingestion_timestamp) : item.created_at, preservedAt: present(raw.preserved_at) ? String(raw.preserved_at) : item.created_at, observationId: present(raw.external_event_id ?? raw.observation_id) ? String(raw.external_event_id ?? raw.observation_id) : undefined, adapter: present(raw.adapter_origin) ? String(raw.adapter_origin) : undefined, normalizer: present(raw.normalizer_origin) ? String(raw.normalizer_origin) : undefined, context: present(raw.source_context) ? String(raw.source_context) : undefined }
}

function Rows({ rows }: { rows: Array<[string, unknown]> }) {
  return <dl className="fact-ledger">{rows.filter(([, value]) => present(value)).map(([label, value]) => <div className="fact-row" key={label}><dt>{label}</dt><dd>{String(value)}</dd></div>)}</dl>
}

function evidenceForRelationship(evidence: Evidence[], relationship: Relationship, entities: Entity[]): Evidence[] {
  const target = entities.find((entity) => entity.id === relationship.target_entity_id)
  const source = entities.find((entity) => entity.id === relationship.source_entity_id)
  return evidence.filter((item) => { const raw = parseJson<{ domain?: string; value?: string }>(item.raw_data); return raw?.domain === source?.value && raw?.value === target?.value })
}

export function NodeInspector({ selectedEntity, result, transformStatus, transformError, onRunTransform }: Props) {
  const relationships = selectedEntity && result ? result.relationships.filter((item) => item.source_entity_id === selectedEntity.id || item.target_entity_id === selectedEntity.id) : []
  const directEvidence = selectedEntity && result ? result.evidence.filter((item) => evidenceMatchesEntity(item, selectedEntity)) : []
  const linkedEvidence = result ? Array.from(new Map([...directEvidence, ...relationships.flatMap((relationship) => evidenceForRelationship(result.evidence, relationship, result.entities))].map((item) => [item.id, item])).values()) : []
  const otherEntity = (relationship: Relationship) => result?.entities.find((entity) => entity.id === (relationship.source_entity_id === selectedEntity?.id ? relationship.target_entity_id : relationship.source_entity_id))
  const image = selectedEntity?.entity_type === 'IMAGE' ? parseJson<ImageFacts>(selectedEntity.attributes) : null
  const contact = selectedEntity && ['EMAIL', 'PHONE', 'USERNAME'].includes(selectedEntity.entity_type) ? parseJson<ContactFacts>(selectedEntity.attributes) : null
  const provenance = provenanceFromEvidence(directEvidence[0])
  const availableTransforms = selectedEntity ? transformsForEntityType(selectedEntity.entity_type) : []
  const location = selectedEntity?.entity_type === 'LOCATION' ? parseJson<{ latitude?: number; longitude?: number }>(selectedEntity.attributes) : null

  const contactRows: Array<[string, unknown]> = selectedEntity?.entity_type === 'EMAIL' ? [['OBSERVED EMAIL', selectedEntity.value], ['NORMALIZED EMAIL', selectedEntity.normalized_value], ['DOMAIN', contact?.domain]]
    : selectedEntity?.entity_type === 'PHONE' ? [['OBSERVED NUMBER', selectedEntity.value], ['NORMALIZED NUMBER', contact?.e164 ?? selectedEntity.normalized_value], ['REGION', contact?.region ?? 'Country could not be determined'], ['NUMBER TYPE', contact?.number_type]]
    : selectedEntity?.entity_type === 'USERNAME' ? [['HANDLE', contact?.handle ?? selectedEntity.normalized_value], ['SOURCE / PLATFORM CONTEXT', provenance?.context || provenance?.source]] : []
  const primaryRows: Array<[string, unknown]> = selectedEntity ? [
    ['ENTITY TYPE', selectedEntity.entity_type],
    ...(contactRows.length ? contactRows : [['OBSERVED VALUE', selectedEntity.value] as [string, unknown], ...(selectedEntity.entity_type !== 'PERSON' && selectedEntity.normalized_value !== selectedEntity.value ? [['NORMALIZED VALUE', selectedEntity.normalized_value] as [string, unknown]] : [])]),
    ['ENTITY ID', selectedEntity.id],
    ['CREATED AT', formatLocalDateTime(selectedEntity.created_at)],
  ] : []

  return (
    <aside className="node-inspector bg-[#0a1220]/48 backdrop-blur-2xl border border-cyan-100/[0.14] rounded-2xl shadow-[inset_0_1px_1px_rgba(255,255,255,0.10),0_18px_45px_rgba(0,0,0,0.5),0_0_24px_rgba(56,189,248,0.04)] relative z-10" aria-labelledby="inspector-title">
      <header className="panel-heading inspector-heading"><div><span className="eyebrow">REGISTRY // {selectedEntity?.id ?? 'NULL'}</span><h2 id="inspector-title">SpecterLoom Node Inspector</h2></div></header>
      <div className="inspector-content">
        <section className="registry-section"><div className="registry-title"><span>01</span><h3>Fact Ledger</h3></div>
          {!selectedEntity ? <p>No persisted node selected.</p> : <>
            <Rows rows={primaryRows} />
            {image && <><h4 className="fact-subheading">FILE FACTS</h4><Rows rows={[['FILENAME', image.original_filename], ['FORMAT', image.format], ['MIME', image.mime_type], ['DIMENSIONS', present(image.width) && present(image.height) ? `${image.width} × ${image.height}` : undefined], ['FILE SIZE', typeof image.byte_size === 'number' ? formatBytes(image.byte_size) : undefined]]} /><h4 className="fact-subheading">INTEGRITY</h4><Rows rows={[['SHA-256', image.sha256], ['PERCEPTUAL HASH', image.perceptual_hash]]} />
              {(image.exif?.Make || image.exif?.Model || image.exif?.LensModel || image.capture_timestamp || image.exif?.Software) && <><h4 className="fact-subheading">CAMERA / EXIF</h4><Rows rows={[['CAMERA MAKE', image.exif?.Make], ['CAMERA MODEL', image.exif?.Model], ['LENS', image.exif?.LensModel], ['CAPTURE TIMESTAMP', image.capture_timestamp], ['SOFTWARE', image.exif?.Software]]} /></>}
              <h4 className="fact-subheading">LOCATION</h4>{image.gps && present(image.gps.latitude) && present(image.gps.longitude) ? <Rows rows={[['LATITUDE', image.gps.latitude], ['LONGITUDE', image.gps.longitude]]} /> : <p>No embedded GPS metadata</p>}</>}
            {location && <><h4 className="fact-subheading">LOCATION</h4><Rows rows={[['LATITUDE', location.latitude], ['LONGITUDE', location.longitude]]} /></>}
          </>}
        </section>
        {selectedEntity && provenance && <section className="registry-section"><div className="registry-title"><span>02</span><h3>Provenance</h3></div><Rows rows={[['SOURCE', provenance.source], ['REFERENCE', provenance.reference], ['OBSERVATION ID', provenance.observationId], ['SOURCE ADAPTER', provenance.adapter], ['NORMALIZER', provenance.normalizer], ['OBSERVATION TIMESTAMP', provenance.observedAt ? formatLocalDateTime(provenance.observedAt) : undefined], ['PRESERVED TIMESTAMP', provenance.preservedAt ? formatLocalDateTime(provenance.preservedAt) : undefined]]} /></section>}
        <section className="registry-section"><div className="registry-title"><span>03</span><h3>Observation Stream</h3></div>{selectedEntity ? relationships.length ? <ul className="observation-list">{relationships.map((relationship) => <li key={relationship.id}><strong>{relationship.relationship_type}</strong><span><b aria-hidden="true">{relationship.source_entity_id === selectedEntity.id ? '→' : '←'}</b>{otherEntity(relationship)?.value ?? `entity:${relationship.target_entity_id}`}</span></li>)}</ul> : <p>No relationships linked.</p> : <p>No persisted node selected.</p>}</section>
        <section className="registry-section"><div className="registry-title"><span>04</span><h3>Evidence Hashes</h3></div>{selectedEntity ? linkedEvidence.length ? <ul className="hash-list">{linkedEvidence.map((item) => <li key={item.id}><span>SHA-256</span><code title={item.sha256}>{abbreviatedHash(item.sha256)}</code></li>)}</ul> : <p>No evidence linked.</p> : <p>No persisted node selected.</p>}</section>
        <section className="registry-section"><div className="registry-title"><span>05</span><h3>Available Transforms</h3></div>{!selectedEntity ? <p>Select a persisted entity to inspect transforms.</p> : availableTransforms.length === 0 ? <p>No transforms available for this entity type.</p> : <div className="transform-actions">{availableTransforms.map((transform) => <div className="transform-action" key={transform.id}><button type="button" disabled={transformStatus === 'RUNNING'} onClick={() => onRunTransform(transform.id)}>{transformStatus === 'RUNNING' ? `RUNNING ${transform.label}` : `RUN ${transform.label}`}</button><small>{transform.description}</small></div>)}<output className={`transform-feedback status-${transformStatus.toLowerCase()}`} aria-live="polite">{transformStatus === 'ERROR' ? transformError : transformStatus}</output></div>}</section>
      </div><footer className="inspector-footer">SELECTED ENTITY // {selectedEntity?.id ?? 'NONE'}</footer>
    </aside>
  )
}
