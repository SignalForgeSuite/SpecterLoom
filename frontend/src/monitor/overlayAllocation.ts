export type OverlayKind = 'label' | 'hover-label' | 'card' | 'thumbnail' | 'callout'
export type OverlayPriority = 'SELECTED_TRACKED' | 'CRITICAL_ALERT' | 'OPERATOR_PINNED' | 'HIGH_IMPORTANCE' | 'NORMAL' | 'BACKGROUND'
export type LevelOfDetail = 'GLOBAL' | 'REGIONAL' | 'LOCAL' | 'SELECTED'

export interface ScreenOverlay {
  id: string
  kind: OverlayKind
  priority: OverlayPriority
  x: number
  y: number
  width: number
  height: number
  label: string
  visible?: boolean
  horizonVisible?: boolean
  selected?: boolean
}

export const DEFAULT_OVERLAY_BUDGETS: Readonly<Record<OverlayKind, number>> = {
  label: 80, 'hover-label': 1, card: 8, thumbnail: 4, callout: 16,
}

const priorityWeight: Record<OverlayPriority, number> = {
  SELECTED_TRACKED: 6, CRITICAL_ALERT: 5, OPERATOR_PINNED: 4, HIGH_IMPORTANCE: 3, NORMAL: 2, BACKGROUND: 1,
}

export function levelOfDetail(scale: number, selected = false): LevelOfDetail {
  if (selected) return 'SELECTED'
  if (scale < .35) return 'GLOBAL'
  if (scale < .7) return 'REGIONAL'
  return 'LOCAL'
}

export function horizonVisible(worldPoint: { x: number; y: number; z: number }, camera: { x: number; y: number; z: number }) {
  return worldPoint.x * camera.x + worldPoint.y * camera.y + worldPoint.z * camera.z > 0
}

export function allocateOverlays(items: readonly ScreenOverlay[], viewport: { width: number; height: number }, budgets = DEFAULT_OVERLAY_BUDGETS) {
  const counts: Record<OverlayKind, number> = { label: 0, 'hover-label': 0, card: 0, thumbnail: 0, callout: 0 }
  const accepted: ScreenOverlay[] = []
  const ordered = [...items].sort((a, b) => Number(b.selected) - Number(a.selected) || priorityWeight[b.priority] - priorityWeight[a.priority] || a.id.localeCompare(b.id))
  for (const item of ordered) {
    if (item.visible === false || item.horizonVisible === false || item.x + item.width / 2 < 0 || item.y + item.height / 2 < 0 || item.x - item.width / 2 > viewport.width || item.y - item.height / 2 > viewport.height || counts[item.kind] >= budgets[item.kind]) continue
    const overlaps = accepted.some(other => Math.abs(item.x - other.x) < (item.width + other.width) / 2 + 4 && Math.abs(item.y - other.y) < (item.height + other.height) / 2 + 4)
    if (overlaps && !item.selected) continue
    accepted.push(item); counts[item.kind] += 1
  }
  return accepted
}

