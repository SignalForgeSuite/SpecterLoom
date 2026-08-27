import { Component, type ErrorInfo, type ReactNode } from 'react'
import { formatLocalDateTime } from '../utils/dateTime'
import { useMonitor } from './MonitorContext'
import { observationVisibilityDiagnosis, type EmptyObservationCause } from './store'

const headings: Record<EmptyObservationCause, string> = {
  NO_DATA: 'NO DATA AVAILABLE',
  TIME_RANGE: 'NO EVENTS MATCH CURRENT TIME RANGE',
  SOURCE: 'NO EVENTS MATCH SOURCE FILTER',
  FRESHNESS: 'NO EVENTS MATCH FRESHNESS FILTER',
  VERIFICATION: 'NO EVENTS MATCH VERIFICATION FILTER',
  ACTIVE_LAYERS: 'NO EVENTS MATCH ACTIVE LAYERS',
  OTHER_FILTERS: 'NO EVENTS MATCH CURRENT FILTERS',
}

class EmptyStateErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('Monitor empty-state rendering failed', error, info) }
  render() { return this.state.failed ? <div className="monitor-empty" role="alert"><b>NO EVENTS IN VIEW</b><span>Filter diagnosis is unavailable.</span></div> : this.props.children }
}

function EmptyObservationContent({ compact = false }: { compact?: boolean }) {
  const { state, dispatch } = useMonitor()
  const diagnosis = observationVisibilityDiagnosis(state)
  const cached = state.observations.filter(item => item.cache_state === 'AVAILABLE' || item.freshness_state === 'OFFLINE_CACHE').length
  const noun = cached === diagnosis.totalAvailable ? 'cached observations' : 'observations'
  return <div className={compact ? 'map-empty-overlay' : 'monitor-empty'} role="status">
    <b>{headings[diagnosis.cause ?? 'OTHER_FILTERS']}</b>
    {diagnosis.cause === 'NO_DATA' ? <span>Refresh feeds to retrieve observations.</span> : <span>AVAILABLE: {diagnosis.totalAvailable.toLocaleString()} {cached ? `· ${cached.toLocaleString()} CACHED` : ''}<br />VISIBLE: {diagnosis.visible.toLocaleString()}</span>}
    {diagnosis.cause === 'TIME_RANGE' && <><span>{diagnosis.totalAvailable.toLocaleString()} {noun} are available outside {diagnosis.timeRange}.<br />Newest available observation: {diagnosis.newestAvailableAt ? formatLocalDateTime(diagnosis.newestAvailableAt) : 'UNKNOWN'}</span><button type="button" onClick={() => dispatch({ type: 'SET_FILTER', key: 'timeRange', value: 'ALL' })}>SHOW AVAILABLE CACHE<small>SET TIME RANGE → ALL</small></button></>}
    {diagnosis.cause !== 'NO_DATA' && diagnosis.cause !== 'TIME_RANGE' && <span>Adjust the identified filter to include available observations.</span>}
  </div>
}

export function EmptyObservationState(props: { compact?: boolean }) {
  return <EmptyStateErrorBoundary><EmptyObservationContent {...props} /></EmptyStateErrorBoundary>
}
