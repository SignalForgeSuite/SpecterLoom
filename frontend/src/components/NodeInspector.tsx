import type { Entity, Evidence, Relationship, TransformResult, TransformStatus } from '../api'
import { transformsForEntityType, type TransformId } from '../transforms/registry'
import { formatLocalDateTime } from '../utils/dateTime'

interface Props {
  selectedEntity: Entity | null
  result: TransformResult | null
  transformStatus: TransformStatus
  transformError: string | null
  onRunTransform: (transformId: TransformId) => void
}

function abbreviatedHash(hash: string): string {
  if (hash.length <= 23) return hash
  return `${hash.slice(0, 12)}…${hash.slice(-8)}`
}

function evidenceForRelationship(evidence: Evidence[], relationship: Relationship, entities: Entity[]): Evidence[] {
  const target = entities.find((entity) => entity.id === relationship.target_entity_id)
  const source = entities.find((entity) => entity.id === relationship.source_entity_id)
  return evidence.filter((item) => {
    try {
      const raw = JSON.parse(item.raw_data) as { domain?: string; value?: string }
      return raw.domain === source?.value && raw.value === target?.value
    } catch { return false }
  })
}

interface ImageFacts { original_filename?: string; format?: string; width?: number; height?: number; byte_size?: number; sha256?: string; perceptual_hash?: string; capture_timestamp?: string; gps?: { latitude?: number; longitude?: number }; exif?: { Make?: string; Model?: string } }

function parseImageFacts(entity: Entity | null): ImageFacts | null {
  if (entity?.entity_type !== 'IMAGE' || !entity.attributes) return null
  try { return JSON.parse(entity.attributes) as ImageFacts } catch { return null }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function NodeInspector({ selectedEntity, result, transformStatus, transformError, onRunTransform }: Props) {
  const relationships = selectedEntity && result ? result.relationships.filter((item) => item.source_entity_id === selectedEntity.id || item.target_entity_id === selectedEntity.id) : []
  const imageEvidence = selectedEntity?.entity_type === 'IMAGE' && result ? result.evidence.filter((item) => {
    if (item.transform_name !== 'ImageIngest') return false
    try { return `sha256:${(JSON.parse(item.raw_data) as { sha256?: string }).sha256}` === selectedEntity.value }
    catch { return false }
  }) : []
  const linkedEvidence = result ? Array.from(new Map([...imageEvidence, ...relationships.flatMap((relationship) => evidenceForRelationship(result.evidence, relationship, result.entities))].map((item) => [item.id, item])).values()) : []
  const otherEntity = (relationship: Relationship) => result?.entities.find((entity) => entity.id === (relationship.source_entity_id === selectedEntity?.id ? relationship.target_entity_id : relationship.source_entity_id))
  const availableTransforms = selectedEntity ? transformsForEntityType(selectedEntity.entity_type) : []
  const imageFacts = parseImageFacts(selectedEntity)
  const location = (() => {
    if (selectedEntity?.entity_type !== 'LOCATION' || !selectedEntity.attributes) return null
    try {
      const parsed = JSON.parse(selectedEntity.attributes) as { latitude?: number; longitude?: number }
      return typeof parsed.latitude === 'number' && typeof parsed.longitude === 'number' ? parsed : null
    } catch { return null }
  })()

  return (
    <aside className="node-inspector bg-[#0a1220]/48 backdrop-blur-2xl border border-cyan-100/[0.14] rounded-2xl shadow-[inset_0_1px_1px_rgba(255,255,255,0.10),0_18px_45px_rgba(0,0,0,0.5),0_0_24px_rgba(56,189,248,0.04)] relative z-10" aria-labelledby="inspector-title">
      <header className="panel-heading inspector-heading"><div><span className="eyebrow">REGISTRY // {selectedEntity?.id ?? 'NULL'}</span><h2 className="text-[15px] font-bold tracking-wide text-slate-100" id="inspector-title">SpecterLoom Node Inspector</h2></div></header>
      <div className="inspector-content">
        <section className="registry-section"><div className="registry-title"><span>01</span><h3>Fact Ledger</h3></div>{selectedEntity ? <dl className="fact-ledger"><dt>ENTITY TYPE</dt><dd>{selectedEntity.entity_type}</dd><dt>OBSERVED VALUE</dt><dd>{selectedEntity.value}</dd>{selectedEntity.entity_type !== 'PERSON' && selectedEntity.normalized_value !== selectedEntity.value && <><dt>NORMALIZED VALUE</dt><dd>{selectedEntity.normalized_value}</dd></>}{imageFacts && <><dt>FILENAME</dt><dd>{imageFacts.original_filename}</dd><dt>FORMAT</dt><dd>{imageFacts.format}</dd><dt>DIMENSIONS</dt><dd>{imageFacts.width} × {imageFacts.height}</dd>{typeof imageFacts.byte_size === 'number' && <><dt>FILE SIZE</dt><dd>{formatBytes(imageFacts.byte_size)}</dd></>}<dt>SHA-256</dt><dd><code title={imageFacts.sha256}>{imageFacts.sha256 ? abbreviatedHash(imageFacts.sha256) : undefined}</code></dd><dt>PERCEPTUAL HASH</dt><dd><code>{imageFacts.perceptual_hash}</code></dd>{(imageFacts.exif?.Make || imageFacts.exif?.Model) && <><dt>CAMERA</dt><dd>{[imageFacts.exif.Make, imageFacts.exif.Model].filter(Boolean).join(' ')}</dd></>}{imageFacts.capture_timestamp && <><dt>CAPTURE TIMESTAMP</dt><dd>{imageFacts.capture_timestamp}</dd></>}{imageFacts.gps && <><dt>GPS COORDINATES</dt><dd>{imageFacts.gps.latitude}, {imageFacts.gps.longitude}</dd></>}</>}{location && <><dt>LATITUDE</dt><dd>{location.latitude}</dd><dt>LONGITUDE</dt><dd>{location.longitude}</dd></>}<dt>ENTITY ID</dt><dd>{selectedEntity.id}</dd><dt>INVESTIGATION ID</dt><dd>{selectedEntity.investigation_id}</dd><dt>CREATED AT</dt><dd><time dateTime={selectedEntity.created_at}>{formatLocalDateTime(selectedEntity.created_at)}</time></dd></dl> : <p>No persisted node selected.</p>}</section>
        <section className="registry-section"><div className="registry-title"><span>02</span><h3>Observation Stream</h3></div>{selectedEntity ? relationships.length ? <ul className="observation-list">{relationships.map((relationship) => <li key={relationship.id}><strong>{relationship.relationship_type}</strong><span><b aria-hidden="true">{relationship.source_entity_id === selectedEntity.id ? '→' : '←'}</b>{otherEntity(relationship)?.value ?? `entity:${relationship.target_entity_id}`}</span></li>)}</ul> : <p>No relationships linked.</p> : <p>No persisted node selected.</p>}</section>
        <section className="registry-section"><div className="registry-title"><span>03</span><h3>SHA-256 Hash Verification Tracker</h3></div>{selectedEntity ? linkedEvidence.length ? <ul className="hash-list">{linkedEvidence.map((item) => <li key={item.id}><span>SHA-256</span><code title={item.sha256}>{abbreviatedHash(item.sha256)}</code></li>)}</ul> : <p>No evidence linked.</p> : <p>No persisted node selected.</p>}</section>
        <section className="registry-section"><div className="registry-title"><span>04</span><h3>Available Transforms</h3></div>
          {!selectedEntity ? <p>Select a persisted entity to inspect transforms.</p> : availableTransforms.length === 0 ? <p>No transforms available for this entity type.</p> : (
            <div className="transform-actions">
              {availableTransforms.map((transform) => (
                <div className="transform-action" key={transform.id}>
                  <button type="button" disabled={transformStatus === 'RUNNING'} onClick={() => onRunTransform(transform.id)}>
                    {transformStatus === 'RUNNING' ? `RUNNING ${transform.label}` : `RUN ${transform.label}`}
                  </button>
                  <small>{transform.description}</small>
                </div>
              ))}
              <output className={`transform-feedback status-${transformStatus.toLowerCase()}`} aria-live="polite">
                {transformStatus === 'ERROR' ? transformError : transformStatus}
              </output>
            </div>
          )}
        </section>
      </div>
      <footer className="inspector-footer">SELECTED ENTITY // {selectedEntity?.id ?? 'NONE'}</footer>
    </aside>
  )
}
