export type RenderReason = 'layer-toggle' | 'filter-change' | 'selection' | 'source-update' | 'camera-reset' | 'camera-focus' | 'overlay-update' | 'resize'

export interface FrameScheduler {
  request(callback: FrameRequestCallback): number
  cancel(handle: number): void
}

const browserScheduler: FrameScheduler = {
  request: callback => requestAnimationFrame(callback),
  cancel: handle => cancelAnimationFrame(handle),
}

export class RenderGovernor {
  private frame: number | null = null
  private holds = new Map<string, number>()
  private listeners = new Set<(timestamp: number, reasons: ReadonlySet<RenderReason>) => void>()
  private reasons = new Set<RenderReason>()
  private hidden = false
  private disposed = false

  constructor(private readonly scheduler: FrameScheduler = browserScheduler) {}

  subscribe(listener: (timestamp: number, reasons: ReadonlySet<RenderReason>) => void) {
    this.assertActive()
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  requestFrame(reason: RenderReason) {
    this.assertActive()
    this.reasons.add(reason)
    this.schedule()
  }

  acquireRenderHold(owner: string) {
    this.assertActive()
    this.holds.set(owner, (this.holds.get(owner) ?? 0) + 1)
    this.schedule()
    let released = false
    return () => { if (released) return; released = true; this.releaseRenderHold(owner) }
  }

  releaseRenderHold(owner: string) {
    const count = this.holds.get(owner) ?? 0
    if (count <= 1) this.holds.delete(owner)
    else this.holds.set(owner, count - 1)
  }

  setHidden(hidden: boolean) {
    if (this.disposed || hidden === this.hidden) return
    this.hidden = hidden
    if (hidden && this.frame !== null) { this.scheduler.cancel(this.frame); this.frame = null }
    if (!hidden) this.requestFrame('overlay-update')
  }

  get continuous() { return this.holds.size > 0 }
  get isHidden() { return this.hidden }

  reset() {
    this.assertActive()
    if (this.frame !== null) this.scheduler.cancel(this.frame)
    this.frame = null
    this.holds.clear()
    this.listeners.clear()
    this.reasons.clear()
    this.hidden = false
  }

  dispose() {
    if (this.disposed) return
    this.reset()
    this.disposed = true
  }

  private schedule() {
    if (this.hidden || this.disposed || this.frame !== null) return
    this.frame = this.scheduler.request(timestamp => {
      this.frame = null
      const reasons = new Set(this.reasons); this.reasons.clear()
      this.listeners.forEach(listener => listener(timestamp, reasons))
      if (this.continuous) this.schedule()
    })
  }

  private assertActive() { if (this.disposed) throw new Error('RenderGovernor has been disposed') }
}
