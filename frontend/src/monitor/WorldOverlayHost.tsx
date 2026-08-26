import { useMemo } from 'react'
import { allocateOverlays, DEFAULT_OVERLAY_BUDGETS, type ScreenOverlay } from './overlayAllocation'

export function WorldOverlayHost({ overlays, width, height }: { overlays: readonly ScreenOverlay[]; width: number; height: number }) {
  const allocated = useMemo(() => allocateOverlays(overlays, { width, height }, DEFAULT_OVERLAY_BUDGETS), [height, overlays, width])
  return <div className="world-overlay-host" data-overlay-count={allocated.length} aria-live="polite">{allocated.map(item => <div key={item.id} className={`world-overlay world-overlay-${item.kind.toLowerCase()}`} data-priority={item.priority} style={{ transform: `translate(${Math.round(item.x)}px, ${Math.round(item.y)}px) translate(-50%, -50%)` }}>{item.label}</div>)}</div>
}
