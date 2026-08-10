import type { Entity, Evidence, Relationship, TransformResult } from '../api'

interface Props { selectedEntity: Entity | null; result: TransformResult | null }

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

export function NodeInspector({ selectedEntity, result }: Props) {
  const relationships = selectedEntity && result ? result.relationships.filter((item) => item.source_entity_id === selectedEntity.id || item.target_entity_id === selectedEntity.id) : []
  const linkedEvidence = result ? Array.from(new Map(relationships.flatMap((relationship) => evidenceForRelationship(result.evidence, relationship, result.entities)).map((item) => [item.id, item])).values()) : []
  const otherEntity = (relationship: Relationship) => result?.entities.find((entity) => entity.id === (relationship.source_entity_id === selectedEntity?.id ? relationship.target_entity_id : relationship.source_entity_id))

  return (
    <aside className="node-inspector bg-[#0a1220]/48 backdrop-blur-2xl border border-cyan-100/[0.14] rounded-2xl shadow-[inset_0_1px_1px_rgba(255,255,255,0.10),0_18px_45px_rgba(0,0,0,0.5),0_0_24px_rgba(56,189,248,0.04)] relative z-10" aria-labelledby="inspector-title">
      <header className="panel-heading inspector-heading"><div><span className="eyebrow">REGISTRY // {selectedEntity?.id ?? 'NULL'}</span><h2 className="text-[15px] font-bold tracking-wide text-slate-100" id="inspector-title">SpecterLoom Node Inspector</h2></div></header>
      <div className="inspector-content">
        <section className="registry-section"><div className="registry-title"><span>01</span><h3>Fact Ledger</h3></div>{selectedEntity ? <dl className="fact-ledger"><dt>ENTITY TYPE</dt><dd>{selectedEntity.entity_type}</dd><dt>VALUE</dt><dd>{selectedEntity.value}</dd><dt>ENTITY ID</dt><dd>{selectedEntity.id}</dd><dt>INVESTIGATION ID</dt><dd>{selectedEntity.investigation_id}</dd><dt>CREATED AT</dt><dd>{new Date(selectedEntity.created_at).toLocaleString()}</dd></dl> : <p>No persisted node selected.</p>}</section>
        <section className="registry-section"><div className="registry-title"><span>02</span><h3>Observation Stream</h3></div>{selectedEntity ? relationships.length ? <ul className="observation-list">{relationships.map((relationship) => <li key={relationship.id}><strong>{relationship.relationship_type}</strong><span><b aria-hidden="true">{relationship.source_entity_id === selectedEntity.id ? '→' : '←'}</b>{otherEntity(relationship)?.value ?? `entity:${relationship.target_entity_id}`}</span></li>)}</ul> : <p>No relationships linked.</p> : <p>No persisted node selected.</p>}</section>
        <section className="registry-section"><div className="registry-title"><span>03</span><h3>SHA-256 Hash Verification Tracker</h3></div>{selectedEntity ? linkedEvidence.length ? <ul className="hash-list">{linkedEvidence.map((item) => <li key={item.id}><span>SHA-256</span><code title={item.sha256}>{abbreviatedHash(item.sha256)}</code></li>)}</ul> : <p>No evidence linked.</p> : <p>No persisted node selected.</p>}</section>
      </div>
      <footer className="inspector-footer">SELECTED ENTITY // {selectedEntity?.id ?? 'NONE'}</footer>
    </aside>
  )
}
