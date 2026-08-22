import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useState, type ReactNode } from 'react'
import type { EventObservation } from '../core/contracts'
import { getSourceHealth, listMonitorObservations, listMonitorSources, refreshUsgsEarthquakes } from '../api'
import { initialMonitorState, monitorReducer } from './store'

const MonitorContext = createContext<ReturnType<typeof useMonitorState> | null>(null)
function useMonitorState() {
  const [state, dispatch] = useReducer(monitorReducer, initialMonitorState)
  const [refreshing, setRefreshing] = useState(false)
  const load = useCallback(async () => {
    const [sources, observations, health] = await Promise.all([listMonitorSources(), listMonitorObservations(), getSourceHealth()])
    dispatch({ type: 'SET_OBSERVATIONS', observations }); dispatch({ type: 'SET_HEALTH', configuredSources: sources.length, state: health.status, error: health.last_error })
    if (sources.some((source) => source.id === 'usgs-earthquake')) dispatch({ type: 'SET_LAYER_ENABLED', id: 'earthquakes' })
  }, [])
  useEffect(() => { void load().catch((error) => dispatch({ type: 'SET_HEALTH', configuredSources: 1, state: 'DEGRADED', error: error instanceof Error ? error.message : 'Monitor data unavailable' })) }, [load])
  const refresh = useCallback(async () => { setRefreshing(true); try { await refreshUsgsEarthquakes(); await load() } catch (error) { try { const [observations, health] = await Promise.all([listMonitorObservations(), getSourceHealth()]); dispatch({ type: 'SET_OBSERVATIONS', observations }); dispatch({ type: 'SET_HEALTH', configuredSources: 1, state: health.status, error: error instanceof Error ? error.message : 'USGS refresh failed' }) } catch { dispatch({ type: 'SET_HEALTH', configuredSources: 1, state: 'DEGRADED', error: 'USGS refresh failed; cached observations could not be reloaded.' }) } } finally { setRefreshing(false) } }, [load])
  const selectedObservation = useMemo<EventObservation | null>(() => state.observations.find((item) => item.id === state.selectedObservationId) ?? null, [state.observations, state.selectedObservationId])
  return { state, dispatch, selectedObservation, refresh, refreshing }
}
export function MonitorProvider({ children }: { children: ReactNode }) { return <MonitorContext.Provider value={useMonitorState()}>{children}</MonitorContext.Provider> }
export function useMonitor() { const value = useContext(MonitorContext); if (!value) throw new Error('useMonitor must be used inside MonitorProvider'); return value }
