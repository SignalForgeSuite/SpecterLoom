import { Component, type ErrorInfo, type ReactNode } from 'react'
import type { AuthUser } from '../api'
import { MonitorProvider } from './MonitorContext'
import { MonitorMap } from './MonitorMap'
import { HealthStrip, LayerFilters, MonitorInspector, TimelinePanel } from './MonitorPanels'

class MonitorErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }; static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('Monitor workspace render failure', error, info) }
  render() { return this.state.failed ? <section className="monitor-fault" role="alert"><h1>MONITOR WORKSPACE UNAVAILABLE</h1><p>Operational data was not modified. Reload the interface to retry.</p><button onClick={() => location.reload()}>RELOAD INTERFACE</button></section> : this.props.children }
}
export function MonitorWorkspace({ user }: { user: AuthUser }) { return <MonitorErrorBoundary><MonitorProvider><main className="monitor-workspace"><HealthStrip userName={user.display_name} role={user.role} /><div className="monitor-layout"><LayerFilters /><MonitorMap /><MonitorInspector /><TimelinePanel /></div></main></MonitorProvider></MonitorErrorBoundary> }
