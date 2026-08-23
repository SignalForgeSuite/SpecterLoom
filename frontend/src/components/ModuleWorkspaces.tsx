import type { ReactNode } from 'react'
import type { FeedHealth, MonitorStatus } from '../api'
import type { FeedHealthState } from '../core/contracts'
import { GlassCard, GlassPanel, SectionHeader, StatusChip } from './ui/Glass'

type MonitorFacts = {
  sources: number
  observations: number
  health: FeedHealthState
  system: MonitorStatus['system_state']
  cache: MonitorStatus['cache_state']
  lastSync: string | null
  detail: FeedHealth | null
}

type WorkspaceProps = {
  monitorFacts: MonitorFacts
  navigate: (id: 'home' | 'investigation' | 'monitor' | 'sources' | 'alerts' | 'field' | 'research' | 'settings') => void
}

function Metric({ label, value, tone = 'neutral' }: { label: string; value: string | number; tone?: 'positive' | 'warning' | 'danger' | 'neutral' }) {
  return <GlassCard className="workspace-metric"><span>{label}</span><strong>{value}</strong><StatusChip state={tone}>{tone === 'positive' ? 'READY' : tone === 'warning' ? 'ATTENTION' : tone === 'danger' ? 'ERROR' : 'STATUS'}</StatusChip></GlassCard>
}

function EmptyState({ title, body }: { title: string; body: string }) {
  return <GlassPanel className="workspace-empty"><span className="workspace-empty-icon">◇</span><div><strong>{title}</strong><p>{body}</p></div></GlassPanel>
}

function WorkspaceShell({ eyebrow, title, description, children }: { eyebrow: string; title: string; description: string; children: ReactNode }) {
  return <section className="module-workspace"><SectionHeader eyebrow={eyebrow} title={title} description={description} />{children}</section>
}

export function SourcesWorkspace({ monitorFacts, navigate }: WorkspaceProps) {
  const healthTone = monitorFacts.health === 'HEALTHY' ? 'positive' : monitorFacts.health === 'DEGRADED' ? 'warning' : 'neutral'
  return <WorkspaceShell eyebrow="INGESTION CONTROL" title="Sources / Adapters" description="Inspect configured intelligence sources, feed health, freshness, and normalization state.">
    <div className="workspace-metrics">
      <Metric label="CONFIGURED SOURCES" value={monitorFacts.sources} tone={monitorFacts.sources > 0 ? 'positive' : 'warning'} />
      <Metric label="CACHED OBSERVATIONS" value={monitorFacts.observations} tone={monitorFacts.observations > 0 ? 'positive' : 'neutral'} />
      <Metric label="CACHE STATE" value={monitorFacts.cache} tone={monitorFacts.cache === 'EMPTY' ? 'warning' : 'positive'} />
      <Metric label="SYSTEM STATE" value={monitorFacts.system} tone={monitorFacts.system === 'ONLINE' ? 'positive' : 'warning'} />
    </div>
    <div className="workspace-grid two-col">
      <GlassPanel className="workspace-primary-card">
        <div className="workspace-card-head"><div><span>CONFIGURED ADAPTER</span><h2>USGS Earthquake Hazards Program</h2></div><StatusChip state={healthTone}>{monitorFacts.health}</StatusChip></div>
        <dl className="workspace-facts">
          <div><dt>LAST SUCCESS</dt><dd>{monitorFacts.detail?.last_success_at ? new Date(monitorFacts.detail.last_success_at).toLocaleString() : 'NEVER'}</dd></div>
          <div><dt>LAST ATTEMPT</dt><dd>{monitorFacts.detail?.last_attempt_at ? new Date(monitorFacts.detail.last_attempt_at).toLocaleString() : 'NEVER'}</dd></div>
          <div><dt>CONSECUTIVE FAILURES</dt><dd>{monitorFacts.detail?.consecutive_failures ?? 0}</dd></div>
          <div><dt>LAST ERROR</dt><dd>{monitorFacts.detail?.last_error ?? 'NONE'}</dd></div>
        </dl>
        <button className="workspace-action" onClick={() => navigate('monitor')}>OPEN LIVE MONITOR →</button>
      </GlassPanel>
      <GlassPanel className="workspace-side-card"><span className="workspace-label">ADAPTER DOCTRINE</span><h3>Source truth stays separate from system truth.</h3><p>Adapter success confirms ingestion, not the truth of the underlying report. Freshness, confidence, and verification remain distinct.</p><div className="workspace-tags"><span>PROVENANCE</span><span>FRESHNESS</span><span>HEALTH</span><span>NORMALIZATION</span></div></GlassPanel>
    </div>
  </WorkspaceShell>
}

export function AlertsWorkspace({ navigate }: WorkspaceProps) {
  return <WorkspaceShell eyebrow="ATTENTION ENGINE" title="Alerts" description="A dedicated watch surface for rules, thresholds, escalations, and acknowledged events.">
    <div className="workspace-grid two-col">
      <GlassPanel className="workspace-primary-card"><div className="workspace-card-head"><div><span>CURRENT STATE</span><h2>No alert rules configured</h2></div><StatusChip state="neutral">IDLE</StatusChip></div><p className="workspace-lead">SpecterLoom will not invent alerts. This workspace is ready for real rules once alert sources and thresholds are defined.</p><div className="alert-lanes"><div><b>01</b><span><strong>SOURCE CONDITION</strong><small>Feed, event, sensor, or case condition.</small></span></div><div><b>02</b><span><strong>RULE EVALUATION</strong><small>Explicit criteria and severity.</small></span></div><div><b>03</b><span><strong>OPERATOR ACTION</strong><small>Acknowledge, inspect, preserve, escalate.</small></span></div></div></GlassPanel>
      <GlassPanel className="workspace-side-card"><span className="workspace-label">READY NEXT</span><h3>First useful alert rule</h3><p>Start with a source-backed condition already available in Monitor, then route the alert back to the originating observation.</p><button className="workspace-action ghost" onClick={() => navigate('monitor')}>VIEW MONITOR DATA →</button></GlassPanel>
    </div>
  </WorkspaceShell>
}

export function FieldWorkspace({ navigate }: WorkspaceProps) {
  return <WorkspaceShell eyebrow="EDGE OPERATIONS" title="Field / Sensors" description="Authorized field devices, local telemetry, degraded-connectivity status, and sensor provenance.">
    <div className="workspace-metrics"><Metric label="AUTHORIZED SENSORS" value="0" /><Metric label="ACTIVE LINKS" value="0" /><Metric label="OFFLINE QUEUE" value="0" /><Metric label="FIELD MODE" value="STANDBY" /></div>
    <div className="workspace-grid two-col"><EmptyState title="No authorized field sensors configured" body="When a real sensor or field adapter is connected, its identity, health, last contact, and provenance will appear here." /><GlassPanel className="workspace-side-card"><span className="workspace-label">FIELD PRINCIPLE</span><h3>No ghost telemetry.</h3><p>Unknown remains unknown. Sensor signal does not equal identity, and last-known position does not equal current position.</p><button className="workspace-action ghost" onClick={() => navigate('sources')}>OPEN SOURCE CONTROL →</button></GlassPanel></div>
  </WorkspaceShell>
}

export function ResearchWorkspace({ navigate }: WorkspaceProps) {
  return <WorkspaceShell eyebrow="EVIDENCE WORKBENCH" title="Research / Evidence" description="Preserve research tasks, source trails, evidence notes, and unresolved questions without losing provenance.">
    <div className="workspace-grid research-grid">
      <GlassPanel className="workspace-primary-card"><div className="workspace-card-head"><div><span>RESEARCH QUEUE</span><h2>No research tasks persisted yet</h2></div><StatusChip state="neutral">EMPTY</StatusChip></div><p className="workspace-lead">The shell is ready. Persistent task creation should be backed by the shared evidence model rather than local-only UI state.</p><div className="evidence-flow"><span>QUESTION</span><i>→</i><span>SOURCE</span><i>→</i><span>EVIDENCE</span><i>→</i><span>ASSESSMENT</span><i>→</i><span>CASE</span></div></GlassPanel>
      <GlassPanel className="workspace-side-card"><span className="workspace-label">CURRENT HANDOFF</span><h3>Investigation remains the evidence destination.</h3><p>Research should be able to preserve an artifact, attach provenance, then hand it into an investigation without duplicating the entity model.</p><button className="workspace-action ghost" onClick={() => navigate('investigation')}>OPEN INVESTIGATION →</button></GlassPanel>
    </div>
  </WorkspaceShell>
}

export function SettingsWorkspace() {
  return <WorkspaceShell eyebrow="LOCAL CONTROL" title="Settings" description="User preferences and system controls. Only implemented settings should appear as interactive controls.">
    <div className="workspace-grid two-col"><GlassPanel className="workspace-primary-card"><div className="workspace-card-head"><div><span>INTERFACE</span><h2>Production visual system</h2></div><StatusChip state="positive">ACTIVE</StatusChip></div><dl className="workspace-facts"><div><dt>THEME</dt><dd>OBSIDIAN / GLASS</dd></div><div><dt>DENSITY</dt><dd>OPERATOR</dd></div><div><dt>LAYOUT</dt><dd>DESKTOP-FIRST / TABLET-READY</dd></div></dl></GlassPanel><EmptyState title="No additional settings exposed" body="Settings will be added only when a real persisted preference or system control exists." /></div>
  </WorkspaceShell>
}
