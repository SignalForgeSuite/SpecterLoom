import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useState, type ReactNode } from 'react'
import type { EventObservation } from '../core/contracts'
import { getMonitorStatus, getSourceHealth, listMonitorObservations, listMonitorSources, refreshUsgsEarthquakes } from '../api'
import { initialMonitorState, monitorReducer } from './store'

const MonitorContext = createContext<ReturnType<typeof useMonitorState> | null>(null)
function useMonitorState() {
  const [state, dispatch] = useReducer(monitorReducer, initialMonitorState)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshState, setRefreshState] = useState<'READY' | 'REFRESHING' | 'SUCCESS' | 'FAILED'>('READY')
  const load = useCallback(async () => {
    const [sources, observations, health, status] = await Promise.all([listMonitorSources(), listMonitorObservations(), getSourceHealth(), getMonitorStatus()])
    dispatch({ type: 'SET_OBSERVATIONS', observations }); dispatch({ type: 'SET_HEALTH', configuredSources: sources.length, state: health.status, systemState: status.system_state, error: health.last_error, lastAttemptAt: health.last_attempt_at, lastSuccessAt: health.last_success_at, consecutiveFailures: health.consecutive_failures, cachedObservations: status.cached_observations, cacheState: status.cache_state })
    if (sources.some((source) => source.id === 'usgs-earthquake')) dispatch({ type: 'SET_LAYER_ENABLED', id: 'earthquakes' })
  }, [])
  useEffect(() => { void load().catch((error) => dispatch({ type: 'SET_HEALTH', configuredSources: 1, state: 'DEGRADED', error: error instanceof Error ? error.message : 'Monitor data unavailable' })) }, [load])
  const refresh = useCallback(async () => { if (refreshing) return; setRefreshing(true); setRefreshState('REFRESHING'); try { await refreshUsgsEarthquakes(); await load(); setRefreshState('SUCCESS') } catch (error) { setRefreshState('FAILED'); try { await load() } catch { dispatch({ type: 'SET_HEALTH', configuredSources: 1, state: 'DEGRADED', systemState: 'DEGRADED', error: error instanceof Error ? error.message : 'USGS refresh failed; cached observations remain in the local vault.' }) } } finally { setRefreshing(false) } }, [load, refreshing])
  const selectedObservation = useMemo<EventObservation | null>(() => state.observations.find((item) => item.id === state.selectedObservationId) ?? null, [state.observations, state.selectedObservationId])
  return { state, dispatch, selectedObservation, refresh, refreshing, refreshState }
}
export function MonitorProvider({ children }: { children: ReactNode }) { return <MonitorContext.Provider value={useMonitorState()}>{children}</MonitorContext.Provider> }
export function useMonitor() { const value = useContext(MonitorContext); if (!value) throw new Error('useMonitor must be used inside MonitorProvider'); return value }
