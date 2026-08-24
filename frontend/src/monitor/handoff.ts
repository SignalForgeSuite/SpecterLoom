import type { ObservationHandoffResult } from '../api'

export function openHandoffInvestigation(
  result: ObservationHandoffResult,
  navigate: (investigationId: number) => void,
): void {
  navigate(result.investigation.id)
}
