import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { currentUser, getSourceHealth, listInvestigations, listMonitorObservations, listMonitorSources, login, logout, setAccessToken, type AuthUser, type Investigation } from '../api'
import type { FeedHealthState, ModuleId } from '../core/contracts'
import { MonitorWorkspace } from '../monitor/MonitorWorkspace'

const modules: Array<{ id: Exclude<ModuleId, 'home' | 'settings'>; title: string; status: string; empty: string }> = [
  { id: 'investigation', title: 'INVESTIGATION', status: 'OPERATIONAL', empty: '' },
  { id: 'monitor', title: 'GLOBAL / FIELD MONITOR', status: 'OPERATIONAL', empty: '' },
  { id: 'sources', title: 'SOURCES / ADAPTERS', status: '1 SOURCE', empty: 'USGS Earthquake Hazards Program.' },
  { id: 'alerts', title: 'ALERTS', status: 'NOT CONFIGURED', empty: 'No alert rules configured.' },
  { id: 'field', title: 'FIELD / SENSORS', status: 'NOT CONFIGURED', empty: 'No authorized field sensors configured.' },
  { id: 'research', title: 'RESEARCH / EVIDENCE TASKS', status: 'FOUNDATION READY', empty: 'Research task module foundation.' },
]

export function moduleFromPath(pathname: string): ModuleId { const parts = pathname.split('/').filter(Boolean); const value = (parts[0] === 'modules' ? parts[1] : parts[0]) as ModuleId; return ['investigation','monitor','sources','alerts','field','research','settings'].includes(value) ? value : 'home' }
function routeModule(): ModuleId { return moduleFromPath(location.pathname) }

function Login({ onAuthenticated }: { onAuthenticated: (user: AuthUser) => void }) {
  const [username, setUsername] = useState(''); const [password, setPassword] = useState(''); const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState(false)
  const submit = async (event: FormEvent) => { event.preventDefault(); setBusy(true); setError(null); try { const result = await login(username, password); setAccessToken(result.access_token); onAuthenticated(result.user) } catch (failure) { setError(failure instanceof Error ? failure.message : 'Access denied') } finally { setBusy(false) } }
  return <main className="access-screen"><div className="access-radar" aria-hidden="true"/><section className="access-panel" aria-labelledby="access-title"><p className="access-kicker">RESILIENT INTELLIGENCE CONSOLE</p><h1 id="access-title">SPECTERLOOM</h1><p className="access-subtitle">SYSTEM ACCESS</p><form onSubmit={submit}><label>USERNAME<input autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required autoFocus /></label><label>PASSWORD / PIN<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>{error && <p className="access-error" role="alert">{error}</p>}<button disabled={busy}>{busy ? 'AUTHENTICATING' : 'ACCESS SYSTEM'}</button></form><dl className="node-facts"><div><dt>LOCAL NODE</dt><dd>READY</dd></div><div><dt>DATABASE</dt><dd>LOCAL VAULT</dd></div><div><dt>VERSION</dt><dd>0.2.0</dd></div><div><dt>CONNECTIVITY</dt><dd>LOCAL ONLINE</dd></div></dl></section></main>
}

function Launcher({ investigations, monitorFacts, navigate }: { investigations: Investigation[]; monitorFacts: { sources: number; observations: number; health: FeedHealthState }; navigate: (id: ModuleId) => void }) {
  const recent = investigations[0]
  return <section className="module-launcher"><header><p className="eyebrow">OPERATING ENVIRONMENT</p><h1>MODULE LAUNCHER</h1><p>Select a workspace. Unconfigured capabilities report no operational data.</p></header><div className="module-grid">{modules.map((module) => <button key={module.id} className="module-card" onClick={() => navigate(module.id)}><span className="module-status">{module.id === 'monitor' ? monitorFacts.health : module.status}</span><strong>{module.title}</strong>{module.id === 'investigation' ? <span>{investigations.filter((item) => item.status === 'OPEN').length} open cases{recent ? ` · Recent: ${recent.name}` : ''}</span> : module.id === 'monitor' ? <span>{monitorFacts.sources} SOURCE · {monitorFacts.observations} RECENT OBSERVATIONS</span> : <span>{module.empty}</span>}<i aria-hidden="true">OPEN →</i></button>)}</div></section>
}

export function ApplicationShell({ investigation }: { investigation: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null); const [checking, setChecking] = useState(true); const [active, setActive] = useState<ModuleId>(routeModule); const [investigations, setInvestigations] = useState<Investigation[]>([])
  const [monitorFacts, setMonitorFacts] = useState<{ sources: number; observations: number; health: FeedHealthState }>({ sources: 0, observations: 0, health: 'UNKNOWN' })
  useEffect(() => { currentUser().then(setUser).catch(() => setAccessToken(null)).finally(() => setChecking(false)) }, [])
  useEffect(() => { if (user) listInvestigations().then(setInvestigations).catch(() => setInvestigations([])) }, [user])
  useEffect(() => { if (user) Promise.all([listMonitorSources(), listMonitorObservations(), getSourceHealth()]).then(([sources, observations, health]) => setMonitorFacts({ sources: sources.length, observations: observations.filter((item) => Date.now() - Date.parse(item.observed_at) <= 86_400_000).length, health: health.status })).catch(() => setMonitorFacts((current) => ({ ...current, health: 'DEGRADED' }))) }, [user, active])
  useEffect(() => { const handler = () => setActive(routeModule()); addEventListener('popstate', handler); return () => removeEventListener('popstate', handler) }, [])
  const navigate = (id: ModuleId) => { history.pushState({}, '', id === 'home' ? '/' : id === 'monitor' ? '/monitor' : `/modules/${id}`); setActive(id) }
  if (checking) return <main className="access-screen"><p className="system-check">VERIFYING LOCAL SESSION</p></main>
  if (!user) return <Login onAuthenticated={setUser} />
  const selected = modules.find((item) => item.id === active)
  return <main className={`system-shell ${active === 'investigation' ? 'investigation-active' : ''}`}><aside className="global-nav"><button className="brand" onClick={() => navigate('home')}>SL<span>02</span></button>{([['home','HOME'],['investigation','INVESTIGATION'],['monitor','MONITOR'],['sources','SOURCES'],['alerts','ALERTS'],['field','FIELD'],['research','RESEARCH'],['settings','SETTINGS']] as [ModuleId,string][]).map(([id,label]) => <button key={id} className={active === id ? 'active' : ''} aria-current={active === id ? 'page' : undefined} onClick={() => navigate(id)}>{label}</button>)}<button className="signout" onClick={() => void logout().then(() => setUser(null))}>LOCK</button></aside><div className="shell-main"><header className="context-bar"><span><small>CURRENT MODULE</small>{active === 'home' ? 'MODULE LAUNCHER' : selected?.title ?? 'SETTINGS'}</span><span><small>SYSTEM STATE</small><b className="state-online">ONLINE</b></span><span><small>FEED STATE</small>{monitorFacts.sources} SOURCE · {monitorFacts.health}</span><span><small>USER / ROLE</small>{user.display_name} · {user.role}</span></header>{active === 'home' ? <Launcher investigations={investigations} monitorFacts={monitorFacts} navigate={navigate} /> : active === 'investigation' ? <div className="investigation-host">{investigation}</div> : active === 'monitor' ? <MonitorWorkspace user={user} /> : <section className="empty-module"><p className="eyebrow">FOUNDATION WORKSPACE</p><h1>{selected?.title ?? 'SETTINGS'}</h1><p>{selected?.empty ?? 'User and system preference controls are not configured.'}</p><button onClick={() => navigate('home')}>RETURN TO MODULE LAUNCHER</button></section>}</div></main>
}
