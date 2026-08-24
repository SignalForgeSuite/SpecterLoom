import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useState, type ReactNode } from 'react'
import type { EventObservation } from '../core/contracts'
import { getMonitorStatus, getSourceHealth, listMonitorObservations, listMonitorSources, refreshNwsAlerts, refreshUsgsEarthquakes } from '../api'
import { initialMonitorState, monitorReducer } from './store'

const MonitorContext = createContext<ReturnType<typeof useMonitorState> | null>(null)
function useMonitorState() {
  const [state, dispatch] = useReducer(monitorReducer, initialMonitorState)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshState, setRefreshState] = useState<'READY' | 'REFRESHING' | 'SUCCESS' | 'FAILED'>('READY')
  const load = useCallback(async () => {
    const sources = await listMonitorSources(); const [observations, health, status] = await Promise.all([listMonitorObservations(), Promise.all(sources.map(source => getSourceHealth(source.id))), getMonitorStatus()])
    dispatch({ type: 'SET_OBSERVATIONS', observations }); dispatch({ type: 'SET_SOURCE_HEALTH', health: Object.fromEntries(health.map(item => [item.source_id, item.status])) }); dispatch({ type: 'SET_HEALTH', configuredSources: sources.length, state: status.system_state === 'ONLINE' ? 'HEALTHY' : status.system_state, systemState: status.system_state, healthy: status.healthy, degraded: status.degraded, offline: status.offline, error: health.map(item => item.last_error).filter(Boolean).join('; ') || null, lastSuccessAt: status.last_success_at, cachedObservations: status.cached_observations, cacheState: status.cache_state })
    if (sources.some((source) => source.id === 'usgs-earthquake')) dispatch({ type: 'SET_LAYER_ENABLED', id: 'earthquakes' })
    if (sources.some((source) => source.id === 'nws-alerts')) dispatch({ type: 'SET_LAYER_ENABLED', id: 'weather' })
  }, [])
  useEffect(() => { void load().catch((error) => dispatch({ type: 'SET_HEALTH', configuredSources: 1, state: 'DEGRADED', error: error instanceof Error ? error.message : 'Monitor data unavailable' })) }, [load])
  const refresh = useCallback(async () => { if (refreshing) return; setRefreshing(true); setRefreshState('REFRESHING'); const results = await Promise.allSettled([refreshUsgsEarthquakes(), refreshNwsAlerts()]); try { await load() } catch (error) { dispatch({ type: 'SET_HEALTH', configuredSources: 2, state: 'DEGRADED', systemState: 'DEGRADED', error: error instanceof Error ? error.message : 'Monitor refresh failed; cached observations remain available.' }) } setRefreshState(results.some(item => item.status === 'rejected') ? 'FAILED' : 'SUCCESS'); setRefreshing(false) }, [load, refreshing])
  const selectedObservation = useMemo<EventObservation | null>(() => state.observations.find((item) => item.id === state.selectedObservationId) ?? null, [state.observations, state.selectedObservationId])
  return { state, dispatch, selectedObservation, refresh, refreshing, refreshState }
}
export function MonitorProvider({ children }: { children: ReactNode }) { return <MonitorContext.Provider value={useMonitorState()}>{children}</MonitorContext.Provider> }
export function useMonitor() { const value = useContext(MonitorContext); if (!value) throw new Error('useMonitor must be used inside MonitorProvider'); return value }
