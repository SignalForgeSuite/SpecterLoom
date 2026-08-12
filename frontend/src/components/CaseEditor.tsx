import { useEffect, useState, type FormEvent } from 'react'
import type { Investigation, InvestigationStatus, InvestigationUpdate } from '../api'
import { formatLocalDateTime } from '../utils/dateTime'

interface Props {
  investigation: Investigation | null
  open: boolean
  submitting: boolean
  error: string | null
  onClose: () => void
  onSubmit: (metadata: InvestigationUpdate) => Promise<void>
}

export function CaseEditor({ investigation, open, submitting, error, onClose, onSubmit }: Props) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [status, setStatus] = useState<InvestigationStatus>('OPEN')
  const [validationError, setValidationError] = useState<string | null>(null)

  useEffect(() => {
    if (!open || !investigation) return
    setName(investigation.name || investigation.target)
    setDescription(investigation.description ?? '')
    setStatus(investigation.status)
    setValidationError(null)
  }, [open, investigation])

  if (!open || !investigation) return null
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const cleanName = name.trim()
    if (!cleanName) { setValidationError('Case name is required.'); return }
    setValidationError(null)
    void onSubmit({ name: cleanName, description: description.trim() || null, status })
  }

  return (
    <div className="entity-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !submitting) onClose() }}>
      <section className="entity-dialog case-editor" role="dialog" aria-modal="true" aria-labelledby="case-editor-title">
        <header className="entity-dialog-heading">
          <div><span className="eyebrow">CASE {investigation.id} // METADATA</span><h2 id="case-editor-title">Edit Case File</h2></div>
          <button className="entity-dialog-close" type="button" disabled={submitting} onClick={onClose} aria-label="Close case editor">×</button>
        </header>
        <form onSubmit={submit}>
          <label htmlFor="case-name">CASE NAME</label>
          <input id="case-name" value={name} maxLength={255} disabled={submitting} onChange={(event) => setName(event.target.value)} autoFocus />
          <label htmlFor="case-description">DESCRIPTION / NOTES</label>
          <textarea id="case-description" value={description} maxLength={10000} rows={5} disabled={submitting} onChange={(event) => setDescription(event.target.value)} />
          <label htmlFor="case-target">PRIMARY TARGET</label>
          <input id="case-target" value={investigation.target} readOnly aria-readonly="true" />
          <label htmlFor="case-status">STATUS</label>
          <select id="case-status" value={status} disabled={submitting} onChange={(event) => setStatus(event.target.value as InvestigationStatus)}>
            <option value="OPEN">OPEN</option>
            <option value="ARCHIVED">ARCHIVED</option>
          </select>
          <div className="case-editor-timestamps">
            <span>CREATED {formatLocalDateTime(investigation.created_at)}</span>
            <span>UPDATED {formatLocalDateTime(investigation.updated_at)}</span>
          </div>
          {(validationError || error) && <p className="entity-dialog-error" role="alert">{validationError || error}</p>}
          <div className="entity-dialog-actions">
            <button type="button" disabled={submitting} onClick={onClose}>CANCEL</button>
            <button type="submit" disabled={submitting}>{submitting ? 'SAVING...' : status === 'ARCHIVED' ? 'ARCHIVE CASE' : investigation.status === 'ARCHIVED' ? 'REOPEN CASE' : 'SAVE CASE'}</button>
          </div>
        </form>
      </section>
    </div>
  )
}
