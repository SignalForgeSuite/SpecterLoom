import { useEffect, useState, type FormEvent } from 'react'
import { listInvestigations, preserveMonitorObservation, type Investigation, type ObservationHandoffResult } from '../api'
import type { EventObservation } from '../core/contracts'
import { openHandoffInvestigation } from './handoff'

interface Props { observation: EventObservation; onClose: () => void; onOpenInvestigation: (id: number) => void }

export function AddToCaseDialog({ observation, onClose, onOpenInvestigation }: Props) {
  const [mode, setMode] = useState<'existing' | 'new'>('existing')
  const [cases, setCases] = useState<Investigation[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [name, setName] = useState(observation.label)
  const [target, setTarget] = useState(`monitor:${observation.source_id}:${observation.source_record_id}`)
  const [loading, setLoading] = useState(true); const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null); const [result, setResult] = useState<ObservationHandoffResult | null>(null)
  useEffect(() => { let live = true; listInvestigations().then((items) => { if (!live) return; setCases(items); setSelectedId(items.find((item) => item.status === 'OPEN')?.id.toString() ?? items[0]?.id.toString() ?? '') }).catch((failure) => live && setError(failure instanceof Error ? failure.message : 'Cases unavailable')).finally(() => live && setLoading(false)); return () => { live = false } }, [])
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError(null)
    const request = mode === 'existing' ? { investigation_id: Number(selectedId) } : { new_investigation: { name: name.trim(), target: target.trim() } }
    if (mode === 'existing' && !selectedId) { setError('Select an existing case.'); return }
    if (mode === 'new' && (!name.trim() || !target.trim())) { setError('Case name and primary target are required.'); return }
    setSubmitting(true); try { setResult(await preserveMonitorObservation(observation.id, request)) } catch (failure) { setError(failure instanceof Error ? failure.message : 'Observation could not be preserved') } finally { setSubmitting(false) }
  }
  return <div className="case-handoff-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !submitting) onClose() }}><section className="case-handoff-dialog" role="dialog" aria-modal="true" aria-labelledby="handoff-title">
    {result ? <><header><small>MONITOR → INVESTIGATION</small><h2 id="handoff-title">{result.reused ? 'ALREADY PRESERVED' : 'ADDED TO CASE'}</h2></header><div className="handoff-success" role="status"><strong>{result.investigation.name}</strong><p>{result.message}</p><dl><div><dt>EVIDENCE</dt><dd>#{result.evidence.id}</dd></div><div><dt>EVENT ENTITY</dt><dd>#{result.entity.id}</dd></div><div><dt>SOURCE</dt><dd>{result.evidence.source_name}</dd></div></dl></div><footer><button type="button" className="primary" onClick={() => openHandoffInvestigation(result, onOpenInvestigation)}>OPEN IN INVESTIGATION</button><button type="button" onClick={onClose}>CLOSE</button></footer></> : <form onSubmit={submit}><header><small>EXPLICIT EVIDENCE PRESERVATION</small><h2 id="handoff-title">ADD TO CASE</h2><p>{observation.label}</p></header><div className="handoff-tabs"><button type="button" aria-pressed={mode === 'existing'} onClick={() => setMode('existing')}>EXISTING CASE</button><button type="button" aria-pressed={mode === 'new'} onClick={() => setMode('new')}>NEW CASE</button></div>{mode === 'existing' ? <label> TARGET CASE<select value={selectedId} onChange={(event) => setSelectedId(event.target.value)} disabled={loading}>{loading ? <option>LOADING CASES…</option> : cases.length ? cases.map((item) => <option value={item.id} key={item.id}>#{item.id} · {item.name} · {item.target} · {item.status}</option>) : <option value="">NO PERSISTED CASES</option>}</select></label> : <><label>CASE NAME<input value={name} maxLength={255} onChange={(event) => setName(event.target.value)} /></label><label>PRIMARY TARGET<input value={target} maxLength={2048} onChange={(event) => setTarget(event.target.value)} /></label></>}<p className="handoff-confirm">Preserve <b>{observation.source_record_id}</b> from <b>{observation.source_id}</b> into {mode === 'existing' ? cases.find((item) => item.id === Number(selectedId))?.name ?? 'the selected case' : name || 'the new case'}.</p>{error && <p className="handoff-error" role="alert">{error}</p>}<footer><button type="submit" className="primary" disabled={submitting || loading}>{submitting ? 'PRESERVING…' : 'CONFIRM ADD TO CASE'}</button><button type="button" onClick={onClose} disabled={submitting}>CANCEL</button></footer></form>}
  </section></div>
}
