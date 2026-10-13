import type { Investigation } from '../api'
import { formatLocalDateTime } from '../utils/dateTime'

interface Props {
  investigations: Investigation[]
  loading: boolean
  openingId: number | null
  error: string | null
  onClose: () => void
  onSelect: (investigation: Investigation) => void
}

export function InvestigationHistory({ investigations, loading, openingId, error, onClose, onSelect }: Props) {
  return (
    <div className="history-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <aside className="investigation-history" role="dialog" aria-modal="true" aria-labelledby="history-title">
        <header className="history-header">
          <div><span className="eyebrow">INVESTIGATIONS // CASE VAULT</span><h2 id="history-title">Investigation History</h2></div>
          <button type="button" onClick={onClose} aria-label="Close investigation history">×</button>
        </header>
        <div className="history-content" aria-live="polite">
          {loading ? <p>Loading persisted investigations...</p> : error ? <p className="history-error" role="alert">{error}</p> : investigations.length === 0 ? <p>No investigations saved in this workspace yet. Create an investigation from a target or preserve an event from Monitor to populate your case history.</p> : (
            <ul className="history-list">
              {investigations.map((investigation) => (
                <li key={investigation.id}>
                  <button type="button" disabled={openingId !== null} onClick={() => onSelect(investigation)}>
                    <strong>{investigation.name}</strong>
                    <span><b>PRIMARY TARGET</b> {investigation.target}</span>
                    <span><b>STATUS</b> {investigation.status}</span>
                    <time dateTime={investigation.updated_at}>Updated {formatLocalDateTime(investigation.updated_at)}</time>
                    <span>Case {investigation.id}</span>
                    {openingId === investigation.id && <em>OPENING...</em>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
    </div>
  )
}
