import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Activity, ArrowUpRight, BellRing, BookOpen, Boxes, CheckCircle2, Database, FileSearch, LockKeyhole, LogOut, Radar, Radio, ListFilter, Globe2, Settings2, WifiOff, Tv, Camera, ShieldAlert } from 'lucide-react'
import { currentUser, getMonitorStatus, getSourceHealth, listInvestigations, listMonitorObservations, listMonitorSources, login, logout, setAccessToken, type AuthUser, type FeedHealth, type Investigation, type MonitorStatus } from '../api'
import type { FeedHealthState, ModuleId } from '../core/contracts'
import { MonitorWorkspace } from '../monitor/MonitorWorkspace'
import { GlobalNewsroom } from './GlobalNewsroom'
import { CameraAtlas } from './CameraAtlas'
import { VigilanceWorkspace } from './VigilanceWorkspace'
import { AlertsWorkspace, FieldWorkspace, ResearchWorkspace, SettingsWorkspace, SourcesWorkspace } from './ModuleWorkspaces'
import { AppAtmosphere, GlassCard, GlassPanel, PrimaryButton, SectionHeader, StatusChip, TextInput, type OperationalState } from './ui/Glass'

const modules: Array<{ id: Exclude<ModuleId, 'home' | 'settings'>; title: string; status: string; empty: string; icon: typeof Boxes }> = [
  { id: 'investigation', title: 'Investigation', status: 'OPERATIONAL', empty: '', icon: FileSearch },
  { id: 'monitor', title: 'Global / Field Monitor', status: 'OPERATIONAL', empty: '', icon: Radar },
  { id: 'timeline', title: 'Event Timeline', status: 'READY', empty: 'Search and inspect source observations in a focused workspace.', icon: ListFilter },
  { id: 'global-context', title: 'Country Intelligence', status: 'READY', empty: 'World Bank statistics with observation years and provenance.', icon: Globe2 },
  { id: 'newsroom', title: 'Global Newsroom', status: 'STANDBY', empty: 'Discover broadcaster links, verify YouTube videos and open permitted streams.', icon: Tv },
  { id: 'vigilance', title: 'Vigilance', status: 'PILOT', empty: 'Read-only Watch Zone intelligence and source-linked briefs.', icon: ShieldAlert },
  { id: 'camera-atlas', title: 'Camera Atlas', status: 'PILOT', empty: 'Map official Texas traffic cameras and community ALPR documentation.', icon: Camera },
  { id: 'sources', title: 'Sources / Adapters', status: 'CONFIGURED', empty: 'USGS Earthquake Hazards Program.', icon: Database },
  { id: 'alerts', title: 'Alerts', status: 'READY', empty: 'No alert rules configured.', icon: BellRing },
  { id: 'field', title: 'Field / Sensors', status: 'STANDBY', empty: 'No authorized field sensors configured.', icon: Radio },
  { id: 'research', title: 'Research / Evidence', status: 'READY', empty: 'Evidence workspace ready for persisted research tasks.', icon: BookOpen },
]

const navigation: Array<[ModuleId, string, typeof Boxes]> = [
  ['home', 'Home', Boxes], ['investigation', 'Investigation', FileSearch], ['monitor', 'Monitor', Radar], ['timeline', 'Timeline', ListFilter], ['global-context', 'Countries', Globe2], ['newsroom', 'Newsroom', Tv], ['camera-atlas', 'Camera Atlas', Camera], ['vigilance', 'Vigilance', ShieldAlert], ['sources', 'Sources', Database],
  ['alerts', 'Alerts', BellRing], ['field', 'Field', Radio], ['research', 'Research', BookOpen], ['settings', 'Settings', Settings2],
]

export function moduleFromPath(pathname: string): ModuleId {
  const parts = pathname.split('/').filter(Boolean)
  const value = (parts[0] === 'modules' ? parts[1] : parts[0]) as ModuleId
  return ['investigation', 'monitor', 'timeline', 'global-context', 'newsroom', 'camera-atlas', 'vigilance', 'sources', 'alerts', 'field', 'research', 'settings'].includes(value) ? value : 'home'
}

function routeModule(): ModuleId { return moduleFromPath(location.pathname) }

function Login({ onAuthenticated }: { onAuthenticated: (user: AuthUser) => void }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(null)
    try { const result = await login(username, password); setAccessToken(result.access_token); onAuthenticated(result.user) }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Access denied') }
    finally { setBusy(false) }
  }

  return <main className="access-screen" aria-labelledby="access-title"><AppAtmosphere variant="login" /><div className="login-layout"><section className="login-intro" aria-label="SpecterLoom identity"><p className="access-kicker">LOCAL INTELLIGENCE WORKSTATION</p><h1 id="access-title">SpecterLoom</h1><p className="login-lead">Evidence-led investigation and operational awareness in one quiet, accountable workspace.</p><div className="login-principles"><span><CheckCircle2 aria-hidden="true" size={14} />Local by default</span><span><CheckCircle2 aria-hidden="true" size={14} />Provenance preserved</span></div></section><GlassPanel className="access-panel"><div className="panel-heading"><div><p className="access-kicker">SECURE SESSION</p><h2>System access</h2></div><span className="login-status"><Activity aria-hidden="true" size={14} />READY</span></div><p className="access-subtitle">Authenticate to continue to the local console.</p><form onSubmit={submit} noValidate><TextInput label="Username" autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} required autoFocus aria-invalid={Boolean(error)} /><TextInput label="Password / PIN" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required aria-invalid={Boolean(error)} aria-describedby={error ? 'login-error' : undefined} />{error && <p id="login-error" className="access-error" role="alert"><WifiOff aria-hidden="true" size={15} />{error}</p>}<PrimaryButton type="submit" disabled={busy} aria-busy={busy}>{busy ? 'AUTHENTICATING…' : 'ACCESS SYSTEM'}</PrimaryButton></form><p className="access-note">Authenticated local access only. Contact your system administrator if access is unavailable.</p></GlassPanel></div></main>
}

interface LauncherFacts { sources: number; observations: number; health: FeedHealthState; system: MonitorStatus['system_state']; cache: MonitorStatus['cache_state']; lastSync: string | null }

function launcherState(moduleId: ModuleId, monitorFacts: LauncherFacts): OperationalState {
  if (moduleId === 'monitor') return monitorFacts.health === 'HEALTHY' ? 'live' : monitorFacts.health === 'DEGRADED' ? 'degraded' : 'unknown'
  if (moduleId === 'investigation' || moduleId === 'sources') return 'verified'
  return 'unknown'
}

function Launcher({ investigations, monitorFacts, navigate }: { investigations: Investigation[]; monitorFacts: LauncherFacts; navigate: (id: ModuleId) => void }) {
  const recent = investigations[0]
  const openCases = investigations.filter((item) => item.status === 'OPEN').length
  const recentItems = [...investigations.slice(0, 2).map((item) => ({ label: `Case ${item.id}: ${item.name}`, meta: item.status })), ...(monitorFacts.lastSync ? [{ label: `Source sync: ${monitorFacts.health}`, meta: new Date(monitorFacts.lastSync).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) }] : [])].slice(0, 3)
  return <section className="module-launcher" aria-labelledby="launcher-title"><AppAtmosphere /><SectionHeader eyebrow="OPERATING ENVIRONMENT / LOCAL" title="Module launcher" description="Select a workspace. Operational facts come from live or persisted SpecterLoom state; unconfigured capabilities stay explicitly empty." /><div className="module-grid" role="list">{modules.map((module) => { const Icon = module.icon; return <GlassCard key={module.id} className="module-card" as="article"><button onClick={() => navigate(module.id)} aria-label={`Open ${module.title}`}><span className="module-icon" aria-hidden="true"><Icon size={21} strokeWidth={1.7} /></span><StatusChip state={launcherState(module.id, monitorFacts)}>{module.id === 'monitor' ? monitorFacts.health : module.status}</StatusChip><strong>{module.title}</strong>{module.id === 'investigation' ? <span>{openCases} open cases{recent ? ` · Recent: ${recent.name}` : ''}</span> : module.id === 'monitor' ? <span>{monitorFacts.sources} sources · {monitorFacts.observations} cached observations · cache {monitorFacts.cache.toLowerCase()}{monitorFacts.lastSync ? ` · synced ${new Date(monitorFacts.lastSync).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}</span> : <span>{module.empty}</span>}<i aria-hidden="true">Open workspace <ArrowUpRight size={15} /></i></button></GlassCard> })}</div><div className="launcher-bottom"><GlassPanel className="launcher-quick-status"><span className="launcher-panel-label">QUICK STATUS</span><div className="launcher-status-grid"><div><small>OPEN CASES</small><strong>{openCases}</strong></div><div><small>ALERTS</small><strong className="warn">NOT CONFIGURED</strong></div><div><small>OBSERVATIONS</small><strong className="accent">{monitorFacts.observations}</strong></div><div><small>SOURCE HEALTH</small><strong className={monitorFacts.health === 'HEALTHY' ? 'good' : monitorFacts.health === 'DEGRADED' ? 'warn' : ''}>{monitorFacts.health}</strong></div></div></GlassPanel><GlassPanel className="launcher-recent-activity"><span className="launcher-panel-label">RECENT ACTIVITY</span><div className="launcher-activity-list">{recentItems.length > 0 ? recentItems.map((item, index) => <div className="launcher-activity-item" key={`${item.label}-${index}`}><i aria-hidden="true" /><span>{item.label}</span><small>{item.meta}</small></div>) : <div className="launcher-activity-item"><i aria-hidden="true" /><span>No persisted activity yet</span><small>IDLE</small></div>}</div></GlassPanel></div></section>
}

export function ApplicationShell({ investigation }: { investigation: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null); const [checking, setChecking] = useState(true); const [active, setActive] = useState<ModuleId>(routeModule); const [investigations, setInvestigations] = useState<Investigation[]>([])
  const [monitorFacts, setMonitorFacts] = useState<LauncherFacts & { detail: FeedHealth | null }>({ sources: 0, observations: 0, health: 'UNKNOWN', system: 'DEGRADED', cache: 'EMPTY', lastSync: null, detail: null })
  useEffect(() => { currentUser().then(setUser).catch(() => setAccessToken(null)).finally(() => setChecking(false)) }, [])
  useEffect(() => { if (user) listInvestigations().then(setInvestigations).catch(() => setInvestigations([])) }, [user])
  useEffect(() => { if (user) Promise.all([listMonitorSources(), listMonitorObservations(), getSourceHealth(), getMonitorStatus()]).then(([sources, observations, health, status]) => setMonitorFacts({ sources: sources.length, observations: observations.length, health: health.status, system: status.system_state, cache: status.cache_state, lastSync: status.last_success_at, detail: health })).catch(() => setMonitorFacts((current) => ({ ...current, health: 'DEGRADED', system: 'DEGRADED' }))) }, [user, active])
  useEffect(() => { const handler = () => setActive(routeModule()); addEventListener('popstate', handler); return () => removeEventListener('popstate', handler) }, [])
  const navigate = (id: ModuleId, investigationId?: number) => { history.pushState({}, '', id === 'home' ? '/' : id === 'monitor' ? '/monitor' : `/modules/${id}${id === 'investigation' && investigationId ? `?case=${investigationId}` : ''}`); setActive(id); dispatchEvent(new PopStateEvent('popstate')) }
  const endSession = async () => { await logout(); setUser(null) }
  if (checking) return <main className="access-screen"><AppAtmosphere variant="login" /><p className="system-check" role="status">VERIFYING LOCAL SESSION</p></main>
  if (!user) return <Login onAuthenticated={setUser} />
  const selected = modules.find((item) => item.id === active)
  return <main className={`system-shell ${active === 'investigation' ? 'investigation-active' : ''}`}><aside className="global-nav" aria-label="Primary navigation"><button className="brand" aria-label="Open module launcher" onClick={() => navigate('home')}><span className="brand-name">SpecterLoom</span></button><nav>{navigation.map(([id, label, Icon]) => <button key={id} className={active === id ? 'active' : ''} aria-current={active === id ? 'page' : undefined} onClick={() => navigate(id)}><Icon aria-hidden="true" size={17} strokeWidth={1.7} /><span>{label}</span></button>)}</nav><div className="global-nav-footer"><div className="nav-account"><strong>{user.display_name}</strong><small>{user.role}</small></div><button className="signout" onClick={() => void endSession()}><LockKeyhole aria-hidden="true" size={17} /><span>Lock</span></button><button className="logout" onClick={() => void endSession()}><LogOut aria-hidden="true" size={17} /><span>Logout</span></button></div></aside><div className="shell-main"><header className="context-bar"><span><small>CURRENT MODULE</small><strong>{active === 'home' ? 'MODULE LAUNCHER' : selected?.title ?? 'SETTINGS'}</strong></span><span><small>SYSTEM STATE</small><b className={`state-${monitorFacts.system.toLowerCase()}`}><Activity aria-hidden="true" size={13} />{monitorFacts.system}</b></span><span><small>FEED STATE</small><strong>{monitorFacts.sources} SOURCES · {monitorFacts.health}</strong></span><span className="user-context"><small>USER / ROLE</small><strong>{user.display_name} · {user.role}</strong></span></header>{active === 'home' ? <Launcher investigations={investigations} monitorFacts={monitorFacts} navigate={navigate} /> : active === 'investigation' ? <div className="investigation-host">{investigation}</div> : (active === 'monitor' || active === 'timeline' || active === 'global-context') ? <MonitorWorkspace view={active} user={user} onOpenInvestigation={(id) => navigate('investigation', id)} onOpenModule={navigate} /> : active === 'newsroom' ? <GlobalNewsroom /> : active === 'camera-atlas' ? <CameraAtlas /> : active === 'vigilance' ? <VigilanceWorkspace /> : active === 'sources' ? <SourcesWorkspace monitorFacts={monitorFacts} navigate={navigate} /> : active === 'alerts' ? <AlertsWorkspace monitorFacts={monitorFacts} navigate={navigate} /> : active === 'field' ? <FieldWorkspace monitorFacts={monitorFacts} navigate={navigate} /> : active === 'research' ? <ResearchWorkspace monitorFacts={monitorFacts} navigate={navigate} /> : <SettingsWorkspace />}</div></main>
}
