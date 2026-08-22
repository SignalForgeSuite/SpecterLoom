import type { FeedHealthState, FreshnessState, SystemState, VerificationState } from '../core/contracts'
type ChipState = FeedHealthState | FreshnessState | SystemState | VerificationState | 'NO_SOURCES' | 'UNKNOWN_CONFIDENCE'
export function StatusChip({ state, label }: { state: ChipState; label?: string }) { return <span className="status-chip" data-state={state}>{label ?? state.replaceAll('_', ' ')}</span> }
