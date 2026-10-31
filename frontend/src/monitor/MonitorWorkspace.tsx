import { Component, useState, type ErrorInfo, type ReactNode } from 'react'
import type { AuthUser } from '../api'
import type { ModuleId } from '../core/contracts'
import { MonitorProvider, useMonitor } from './MonitorContext'
import { MonitorMap } from './MonitorMap'
import { HealthStrip, LayerFilters, MonitorInspector, TimelinePanel } from './MonitorPanels'
import { AddToCaseDialog } from './AddToCaseDialog'
import { EventSignalBrief } from './EventSignalBrief'
import { GlobalContextPanel } from './GlobalContextPanel'
import type { EventObservation } from '../core/contracts'

class MonitorErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }; static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('MONITOR WORKSPACE FAILURE', error, { componentStack: info.componentStack }) }
  render() { return this.state.failed ? <section className="monitor-fault" role="alert"><h1>MONITOR WORKSPACE UNAVAILABLE</h1><p>Operational data was not modified. Reload the interface to retry.</p><button onClick={() => location.reload()}>RELOAD INTERFACE</button></section> : this.props.children }
}
function MonitorQuickRefresh() {
  const { refresh, refreshing, refreshState } = useMonitor()
  return <div className="monitor-quick-refresh" role="group" aria-label="Monitor feed controls">
    <span>FEED CONTROL · {refreshState}</span>
    <button type="button" className="feed-refresh" onClick={() => void refresh()} disabled={refreshing}>{refreshing ? 'REFRESHING…' : '↻ REFRESH FEEDS'}</button>
  </div>
}
function WorkspaceIntroduction({ eyebrow, title, description, onOpenModule }: { eyebrow: string; title: string; description: string; onOpenModule: (module: ModuleId) => void }) {
  return <header className="focused-workspace-heading">
    <div><small>{eyebrow}</small><h1>{title}</h1><p>{description}</p></div>
    <button type="button" onClick={() => onOpenModule('monitor')}>← RETURN TO MONITOR</button>
  </header>
}
function MonitorContent({ user, onOpenInvestigation, onOpenModule, view }: { user: AuthUser; onOpenInvestigation: (id: number) => void; onOpenModule: (module: ModuleId) => void; view: 'monitor' | 'timeline' | 'global-context' }) {
  const [handoff, setHandoff] = useState<EventObservation | null>(null)
  const [brief, setBrief] = useState<EventObservation | null>(null)
  return <main className={`monitor-workspace ${view !== 'monitor' ? 'focused-workspace' : ''}`}>
    {view === 'monitor' ? <>
      <HealthStrip userName={user.display_name} role={user.role} />
      <MonitorQuickRefresh />
      <nav className="monitor-workspace-shortcuts" aria-label="Related workspaces">
        <button type="button" onClick={() => onOpenModule('timeline')}>EVENT TIMELINE ↗</button>
        <button type="button" onClick={() => onOpenModule('global-context')}>COUNTRY INTELLIGENCE ↗</button>
      </nav>
      <div className="monitor-layout"><LayerFilters /><MonitorMap /><MonitorInspector onHandoff={(request) => { if (request.action === 'ADD_TO_CASE') setHandoff(request.observation) }} /><TimelinePanel onOpenEvent={setBrief} /></div>
    </> : view === 'timeline' ? <>
      <WorkspaceIntroduction eyebrow="EVIDENCE / SOURCE TIME" title="Event Timeline" description="Review source-reported events, inspect their provenance, and preserve selected observations to a case." onOpenModule={onOpenModule} />
      <MonitorQuickRefresh />
      <div className="focused-timeline-layout">
        <LayerFilters />
        <TimelinePanel expanded onOpenEvent={setBrief} />
        <MonitorInspector onHandoff={(request) => { if (request.action === 'ADD_TO_CASE') setHandoff(request.observation) }} />
      </div>
    </> : <>
      <WorkspaceIntroduction eyebrow="GLOBAL CONTEXT / STATISTICAL INTELLIGENCE" title="Country Intelligence" description="Country-level World Bank observations, including their reporting year, freshness, and source. Not live event intelligence." onOpenModule={onOpenModule} />
      <div className="focused-context-layout"><GlobalContextPanel /></div>
    </>}
    {brief && !handoff && <EventSignalBrief observation={brief} onClose={() => setBrief(null)} onOpenNewsroom={() => { setBrief(null); onOpenModule('newsroom') }} onAddToCase={observation => { setBrief(null); setHandoff(observation) }} />}
    {handoff && <AddToCaseDialog observation={handoff} onClose={() => setHandoff(null)} onOpenInvestigation={onOpenInvestigation} />}
  </main>
}
export function MonitorWorkspace({ user, onOpenInvestigation, onOpenModule, view = 'monitor' }: { user: AuthUser; onOpenInvestigation: (id: number) => void; onOpenModule: (module: ModuleId) => void; view?: 'monitor' | 'timeline' | 'global-context' }) {
  return <MonitorErrorBoundary><MonitorProvider><MonitorContent user={user} onOpenInvestigation={onOpenInvestigation} onOpenModule={onOpenModule} view={view} /></MonitorProvider></MonitorErrorBoundary>
}
