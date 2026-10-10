import { Component, useState, type ErrorInfo, type ReactNode } from 'react'
import type { AuthUser } from '../api'
import { MonitorProvider } from './MonitorContext'
import { MonitorMap } from './MonitorMap'
import { HealthStrip, LayerFilters, MonitorInspector, TimelinePanel } from './MonitorPanels'
import { AddToCaseDialog } from './AddToCaseDialog'
import { GlobalContextPanel } from './GlobalContextPanel'
import type { EventObservation } from '../core/contracts'

class MonitorErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }; static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('MONITOR WORKSPACE FAILURE', error, { componentStack: info.componentStack }) }
  render() { return this.state.failed ? <section className="monitor-fault" role="alert"><h1>MONITOR WORKSPACE UNAVAILABLE</h1><p>Operational data was not modified. Reload the interface to retry.</p><button onClick={() => location.reload()}>RELOAD INTERFACE</button></section> : this.props.children }
}
function MonitorContent({ user, onOpenInvestigation }: { user: AuthUser; onOpenInvestigation: (id: number) => void }) { const [handoff, setHandoff] = useState<EventObservation | null>(null); return <main className="monitor-workspace"><HealthStrip userName={user.display_name} role={user.role} /><div className="monitor-layout"><LayerFilters /><MonitorMap /><MonitorInspector onHandoff={(request) => { if (request.action === 'ADD_TO_CASE') setHandoff(request.observation) }} /><TimelinePanel /></div><GlobalContextPanel />{handoff && <AddToCaseDialog observation={handoff} onClose={() => setHandoff(null)} onOpenInvestigation={onOpenInvestigation} />}</main> }
export function MonitorWorkspace({ user, onOpenInvestigation }: { user: AuthUser; onOpenInvestigation: (id: number) => void }) { return <MonitorErrorBoundary><MonitorProvider><MonitorContent user={user} onOpenInvestigation={onOpenInvestigation} /></MonitorProvider></MonitorErrorBoundary> }
