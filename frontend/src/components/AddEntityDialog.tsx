import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { ManualEntityInput, ManualEntityType } from '../api'

const ENTITY_GROUPS: ReadonlyArray<{ label: string; types: readonly ManualEntityType[] }> = [
  { label: 'CONTACT', types: ['PERSON', 'EMAIL', 'PHONE', 'USERNAME'] },
  { label: 'LOCATION / BUSINESS', types: ['BUSINESS', 'ADDRESS', 'PLACE'] },
]
const CONTACT_TYPES: readonly ManualEntityType[] = ['EMAIL', 'PHONE', 'USERNAME', 'PERSON']

interface Props {
  open: boolean
  investigationId: number | null
  submitting: boolean
  error: string | null
  onClose: () => void
  onSubmit: (input: ManualEntityInput) => Promise<void>
}

export function AddEntityDialog({ open, investigationId, submitting, error, onClose, onSubmit }: Props) {
  const [entityType, setEntityType] = useState<ManualEntityType>('PERSON')
  const [value, setValue] = useState('')
  const [sourceName, setSourceName] = useState('')
  const [sourceReference, setSourceReference] = useState('')
  const [notes, setNotes] = useState('')
  const valueInput = useRef<HTMLInputElement>(null)
  const provenanceRequired = CONTACT_TYPES.includes(entityType)

  useEffect(() => { if (open) valueInput.current?.focus() }, [open])
  useEffect(() => {
    if (!open) return
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape' && !submitting) onClose() }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose, open, submitting])

  if (!open) return null
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!investigationId || submitting || !value.trim()) return
    await onSubmit({ entity_type: entityType, value, source_name: sourceName, source_reference: sourceReference, notes })
  }
  return (
    <div className="entity-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !submitting) onClose() }}>
      <section className="entity-dialog" role="dialog" aria-modal="true" aria-labelledby="add-entity-title">
        <div className="entity-dialog-heading">
          <div><span className="eyebrow">CURRENT CASE INGEST</span><h2 id="add-entity-title">ADD ENTITY</h2></div>
          <button type="button" className="entity-dialog-close" onClick={onClose} disabled={submitting} aria-label="Close add entity dialog">×</button>
        </div>
        <form onSubmit={(event) => { void submit(event) }}>
          <label htmlFor="manual-entity-type">ENTITY TYPE</label>
          <select id="manual-entity-type" value={entityType} disabled={submitting} onChange={(event) => setEntityType(event.target.value as ManualEntityType)}>
            {ENTITY_GROUPS.map((group) => <optgroup key={group.label} label={group.label}>{group.types.map((type) => <option key={type} value={type}>{type}</option>)}</optgroup>)}
          </select>
          <label htmlFor="manual-entity-value">VALUE</label>
          <input ref={valueInput} id="manual-entity-value" value={value} maxLength={2048} disabled={submitting} onChange={(event) => setValue(event.target.value)} required />
          {entityType === 'PERSON' && <p className="form-helper">Person entities require an explicit public source or operator observation. A matching name is not identity proof.</p>}
          <label htmlFor="manual-source-name">SOURCE NAME {provenanceRequired && <span aria-hidden="true">*</span>}</label>
          <input id="manual-source-name" value={sourceName} maxLength={255} disabled={submitting} onChange={(event) => setSourceName(event.target.value)} required={provenanceRequired} placeholder={provenanceRequired ? 'Required for contact entities' : 'Manual Investigation Entry (default)'} />
          <label htmlFor="manual-source-reference">SOURCE REFERENCE {provenanceRequired && <span aria-hidden="true">*</span>}</label>
          <input id="manual-source-reference" value={sourceReference} maxLength={4096} disabled={submitting} onChange={(event) => setSourceReference(event.target.value)} required={provenanceRequired} placeholder={provenanceRequired ? 'Public URL, document, or record reference' : 'Optional'} />
          <label htmlFor="manual-entity-notes">NOTES / OBSERVATION</label>
          <textarea id="manual-entity-notes" value={notes} maxLength={10000} rows={3} disabled={submitting} onChange={(event) => setNotes(event.target.value)} />
          {error && <p className="entity-dialog-error" role="alert">{error}</p>}
          {!investigationId && <p className="entity-dialog-error" role="alert">No active investigation</p>}
          <div className="entity-dialog-actions"><button type="button" onClick={onClose} disabled={submitting}>CANCEL</button><button type="submit" disabled={!investigationId || !value.trim() || (provenanceRequired && (!sourceName.trim() || !sourceReference.trim())) || submitting}>{submitting ? 'ADDING…' : 'ADD TO CASE'}</button></div>
        </form>
      </section>
    </div>
  )
}
