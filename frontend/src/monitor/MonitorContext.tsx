import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import type { EventObservation } from '../core/contracts'
import { getAircraftSnapshot, getMonitorStatus, getSourceHealth, listMonitorObservations, listMonitorSources, refreshFirmsThermal, refreshNwsAlerts, refreshPowerOutages, refreshRoadTransport, refreshUsgsEarthquakes, type AircraftSnapshot, type MonitorSource } from '../api'
import { filteredObservations, initialMonitorState, monitorReducer } from './store'
import { GeoProviderManager, type GeoProviderStatus } from './geoProviders'
import { TrackEngine, validMobilityFixes, type MobilityTrack } from '../mobility/trackEngine'
import { runTimedRefreshes, type RefreshDiagnostics } from './refreshDiagnostics'

const MonitorContext = createContext<ReturnType<typeof useMonitorState> | null>(null)
function useMonitorState() {
  const [state, dispatch] = useReducer(monitorReducer, initialMonitorState)
  const [refreshing, setRefreshing] = useState(false)
  const [sources, setSources] = useState<MonitorSource[]>([])
  const [refreshState, setRefreshState] = useState<'READY' | 'REFRESHING' | 'SUCCESS' | 'FAILED'>('READY')
  const [refreshDiagnostics, setRefreshDiagnostics] = useState<RefreshDiagnostics | null>(null)
  const trackEngineRef = useRef(new TrackEngine())
  const [aircraftTracks, setAircraftTracks] = useState<readonly MobilityTrack[]>([])
  const [aircraftSource, setAircraftSource] = useState<AircraftSnapshot | null>(null)
  const startAircraftAnimationRef = useRef<() => void>(() => undefined)
  const geoProviderManagerRef = useRef<GeoProviderManager | null>(null)
  if (!geoProviderManagerRef.current) geoProviderManagerRef.current = new GeoProviderManager()
  const geoProviderManager = geoProviderManagerRef.current
  const [geoProviderStatus, setGeoProviderStatus] = useState<GeoProviderStatus>(() => geoProviderManager.getStatus())
  useEffect(() => geoProviderManager.subscribe(setGeoProviderStatus), [geoProviderManager])
  const initializedLayers = useRef(false)
  const load = useCallback(async () => {
    const sources = await listMonitorSources(); setSources(sources); const [observations, health, status] = await Promise.all([listMonitorObservations(), Promise.all(sources.map(source => getSourceHealth(source.id))), getMonitorStatus()])
    dispatch({ type: 'SET_OBSERVATIONS', observations }); dispatch({ type: 'SET_SOURCE_HEALTH', health: Object.fromEntries(health.map(item => [item.source_id, item.status])) }); dispatch({ type: 'SET_SOURCE_DIAGNOSTICS', diagnostics: health.map(item => ({ sourceId: item.source_id, name: sources.find(source => source.id === item.source_id)?.name ?? item.source_id, status: item.status, error: item.last_error, cacheStatus: item.cache_status, lastSuccessAt: item.last_success_at })) }); dispatch({ type: 'SET_HEALTH', configuredSources: sources.length, state: status.system_state === 'ONLINE' ? 'HEALTHY' : status.system_state, systemState: status.system_state, healthy: status.healthy, degraded: status.degraded, offline: status.offline, error: null, lastSuccessAt: status.last_success_at, cachedObservations: status.cached_observations, cacheState: status.cache_state })
    if (!initializedLayers.current) {
      if (sources.some((source) => source.id === 'usgs-earthquake')) dispatch({ type: 'SET_LAYER_ENABLED', id: 'earthquakes' })
      if (sources.some((source) => source.id === 'nws-alerts')) dispatch({ type: 'SET_LAYER_ENABLED', id: 'weather' })
      if (sources.some((source) => source.id === 'nasa-firms' && source.configured)) dispatch({ type: 'SET_LAYER_ENABLED', id: 'wildfires' })
      if (sources.some((source) => source.id === 'hydro-quebec-outages' && source.configured)) dispatch({ type: 'SET_LAYER_ENABLED', id: 'power' })
      if (sources.some((source) => source.id === 'drivebc-open511' && source.configured)) dispatch({ type: 'SET_LAYER_ENABLED', id: 'roads' })
      initializedLayers.current = true
    }
  }, [])
  useEffect(() => { void load().catch((error) => dispatch({ type: 'SET_HEALTH', configuredSources: 1, state: 'DEGRADED', error: error instanceof Error ? error.message : 'Monitor data unavailable' })) }, [load])
  useEffect(() => {
    let stopped = false; let timer: ReturnType<typeof setTimeout> | undefined
    const poll = async () => { try { const snapshot = await getAircraftSnapshot(); if (!stopped) { const fixes = validMobilityFixes(snapshot?.tracks); setAircraftSource({ ...snapshot, tracks: fixes, records_received: fixes.length }); setAircraftTracks(trackEngineRef.current.ingest(fixes)); startAircraftAnimationRef.current() } } catch (error) { if (!stopped) { console.error('Aircraft source degraded; Monitor remains available', error); setAircraftSource(current => current ? { ...current, status: 'DEGRADED' } : null) } } finally { if (!stopped) timer = setTimeout(poll, 20_000) } }
    void poll(); return () => { stopped = true; if (timer) clearTimeout(timer); trackEngineRef.current.clear() }
  }, [])
  useEffect(() => {
    let frame: number | undefined
    const animate = () => {
      if (!document.hidden && trackEngineRef.current.needsAnimation()) {
        setAircraftTracks(trackEngineRef.current.update())
        frame = requestAnimationFrame(animate)
      } else frame = undefined
    }
    const resume = () => { if (!document.hidden && frame === undefined && trackEngineRef.current.needsAnimation()) frame = requestAnimationFrame(animate) }
    startAircraftAnimationRef.current = resume
    resume(); document.addEventListener('visibilitychange', resume)
    return () => { startAircraftAnimationRef.current = () => undefined; document.removeEventListener('visibilitychange', resume); if (frame !== undefined) cancelAnimationFrame(frame) }
  }, [])
  const refresh = useCallback(async () => { if (refreshing) return; setRefreshing(true); setRefreshState('REFRESHING'); const { results, diagnostics } = await runTimedRefreshes([['USGS', refreshUsgsEarthquakes], ['NWS', refreshNwsAlerts], ['FIRMS', refreshFirmsThermal], ['POWER', refreshPowerOutages], ['ROADS', refreshRoadTransport]]); const reloadStarted = performance.now(); try { await load() } catch (error) { dispatch({ type: 'SET_HEALTH', configuredSources: 5, state: 'DEGRADED', systemState: 'DEGRADED', error: error instanceof Error ? error.message : 'Monitor refresh failed; cached observations remain available.' }) } diagnostics.observationReloadMs = performance.now() - reloadStarted; setRefreshDiagnostics(diagnostics); console.info('MONITOR REFRESH PROFILE', { sources: diagnostics.sources, backendSourceRefreshMs: diagnostics.totalMs, observationReloadAndSerializationMs: diagnostics.observationReloadMs, totalMs: diagnostics.totalMs + diagnostics.observationReloadMs }); setRefreshState(results.some(item => item.status === 'rejected') ? 'FAILED' : 'SUCCESS'); setRefreshing(false) }, [load, refreshing])
  const selectedObservation = useMemo<EventObservation | null>(() => state.observations.find((item) => item.id === state.selectedObservationId) ?? null, [state.observations, state.selectedObservationId])
  const visibleObservations = useMemo(() => filteredObservations(state), [state])
  useEffect(() => { if (state.selectedObservationId && !visibleObservations.some(item => item.id === state.selectedObservationId)) dispatch({ type: 'SELECT', id: null }) }, [state.selectedObservationId, visibleObservations])
  const selectedTrack = aircraftTracks.find(track => track.id === state.selectedTrackId) ?? null
  return { state, dispatch, sources, visibleObservations, selectedObservation, aircraftTracks, aircraftSource, selectedTrack, refresh, refreshing, refreshState, refreshDiagnostics, geoProviderManager, geoProviderStatus }
}
export function MonitorProvider({ children }: { children: ReactNode }) { return <MonitorContext.Provider value={useMonitorState()}>{children}</MonitorContext.Provider> }
export function useMonitor() { const value = useContext(MonitorContext); if (!value) throw new Error('useMonitor must be used inside MonitorProvider'); return value }
