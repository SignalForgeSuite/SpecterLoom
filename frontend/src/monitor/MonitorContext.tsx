import { createContext, useContext, useMemo, useReducer, type ReactNode } from 'react'
import type { EventObservation } from '../core/contracts'
import { initialMonitorState, monitorReducer } from './store'

const MonitorContext = createContext<ReturnType<typeof useMonitorState> | null>(null)
function useMonitorState() {
  const [state, dispatch] = useReducer(monitorReducer, initialMonitorState)
  const selectedObservation = useMemo<EventObservation | null>(() => state.observations.find((item) => item.id === state.selectedObservationId) ?? null, [state.observations, state.selectedObservationId])
  return { state, dispatch, selectedObservation }
}
export function MonitorProvider({ children }: { children: ReactNode }) { return <MonitorContext.Provider value={useMonitorState()}>{children}</MonitorContext.Provider> }
export function useMonitor() { const value = useContext(MonitorContext); if (!value) throw new Error('useMonitor must be used inside MonitorProvider'); return value }
