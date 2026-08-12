import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import type { ImageUploadInput } from '../api'

const SUPPORTED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const MAX_BYTES = 25 * 1024 * 1024

interface Props {
  open: boolean
  investigationId: number | null
  submitting: boolean
  error: string | null
  resultMessage: string | null
  onClose: () => void
  onSubmit: (input: ImageUploadInput) => Promise<void>
}

export function AddImageDialog({ open, investigationId, submitting, error, resultMessage, onClose, onSubmit }: Props) {
  const [file, setFile] = useState<File | null>(null)
  const [sourceName, setSourceName] = useState('')
  const [sourceReference, setSourceReference] = useState('')
  const [notes, setNotes] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) { setFile(null); setSourceName(''); setSourceReference(''); setNotes(''); setLocalError(null) }
    else fileInput.current?.focus()
  }, [open])

  if (!open) return null
  const chooseFile = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0] ?? null
    setLocalError(null)
    if (selected && !SUPPORTED_TYPES.has(selected.type)) { setFile(null); setLocalError('Supported image formats are JPEG, PNG, and WEBP'); return }
    if (selected && selected.size > MAX_BYTES) { setFile(null); setLocalError('Image exceeds the 25 MB upload limit'); return }
    setFile(selected)
  }
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!investigationId) { setLocalError('No active investigation'); return }
    if (!file || submitting) return
    await onSubmit({ file, source_name: sourceName, source_reference: sourceReference, notes })
  }
  return (
    <div className="entity-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !submitting) onClose() }}>
      <section className="entity-dialog image-dialog" role="dialog" aria-modal="true" aria-labelledby="add-image-title">
        <div className="entity-dialog-heading"><div><span className="eyebrow">CURRENT CASE INGEST</span><h2 id="add-image-title">ADD IMAGE</h2></div><button type="button" className="entity-dialog-close" onClick={onClose} disabled={submitting} aria-label="Close add image dialog">×</button></div>
        <form onSubmit={(event) => { void submit(event) }}>
          <label htmlFor="image-file">IMAGE FILE</label>
          <input ref={fileInput} id="image-file" type="file" accept="image/jpeg,image/png,image/webp" disabled={submitting} onChange={chooseFile} required />
          {file && <div className="selected-file" aria-live="polite"><strong>{file.name}</strong><span>{(file.size / 1024).toFixed(1)} KB · ready to process</span></div>}
          <p className="form-helper">JPEG, PNG, or WEBP · 25 MB maximum. The image is added to the current case.</p>
          <label htmlFor="image-source-name">SOURCE NAME</label><input id="image-source-name" value={sourceName} maxLength={255} disabled={submitting} onChange={(event) => setSourceName(event.target.value)} placeholder="Optional; defaults to Local Image Ingest" />
          <label htmlFor="image-source-reference">SOURCE REFERENCE</label><input id="image-source-reference" value={sourceReference} maxLength={4096} disabled={submitting} onChange={(event) => setSourceReference(event.target.value)} placeholder="Public URL, document, or evidence reference" />
          <label htmlFor="image-notes">NOTES</label><textarea id="image-notes" value={notes} maxLength={10000} rows={3} disabled={submitting} onChange={(event) => setNotes(event.target.value)} />
          {(localError || error) && <p className="entity-dialog-error" role="alert">{localError || error}</p>}
          {resultMessage && <p className="entity-dialog-success" role="status">{resultMessage}</p>}
          {!investigationId && <p className="entity-dialog-error" role="alert">No active investigation</p>}
          <div className="entity-dialog-actions"><button type="button" onClick={onClose} disabled={submitting}>CANCEL</button><button type="submit" disabled={!investigationId || !file || submitting}>{submitting ? 'PROCESSING IMAGE…' : 'UPLOAD TO CASE'}</button></div>
        </form>
      </section>
    </div>
  )
}
