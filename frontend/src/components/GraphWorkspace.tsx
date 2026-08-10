import cytoscape, { type Core } from 'cytoscape'
import { useEffect, useRef, useState } from 'react'

export function GraphWorkspace() {
  const containerRef = useRef<HTMLDivElement>(null)
  const cytoscapeRef = useRef<Core | null>(null)
  const [isEmpty, setIsEmpty] = useState(true)

  useEffect(() => {
    const container = containerRef.current
    if (!container || cytoscapeRef.current) return

    const graph = cytoscape({
      container,
      elements: [],
      minZoom: 0.25,
      maxZoom: 3,
      wheelSensitivity: 0.2,
      style: [
        {
          selector: 'node',
          style: {
            'background-color': '#38bdf8',
            'border-color': '#d8f3ff',
            'border-width': 1,
            color: '#d8f3ff',
            label: 'data(label)',
            'font-family': 'ui-monospace, SFMono-Regular, Menlo, monospace',
            'font-size': 9,
          },
        },
        {
          selector: 'edge',
          style: {
            width: 1,
            'line-color': '#264653',
            'target-arrow-color': '#38bdf8',
            'target-arrow-shape': 'triangle',
            'curve-style': 'bezier',
          },
        },
      ],
    })

    cytoscapeRef.current = graph
    const updateEmptyState = () => setIsEmpty(graph.elements().empty())
    graph.on('add remove', updateEmptyState)

    const resizeGraph = () => graph.resize()
    const resizeObserver = new ResizeObserver(resizeGraph)
    resizeObserver.observe(container)
    window.addEventListener('resize', resizeGraph)

    return () => {
      window.removeEventListener('resize', resizeGraph)
      resizeObserver.disconnect()
      graph.off('add remove', updateEmptyState)
      graph.destroy()
      cytoscapeRef.current = null
    }
  }, [])

  return (
    <section className="graph-workspace relative z-10 overflow-hidden rounded-2xl border border-cyan-100/[0.14] bg-[#0a1220]/48 backdrop-blur-2xl shadow-[inset_0_1px_1px_rgba(255,255,255,0.10),0_18px_45px_rgba(0,0,0,0.5),0_0_24px_rgba(56,189,248,0.04)]" aria-labelledby="graph-title">
      <header className="panel-heading">
        <div>
          <span className="eyebrow">ENTITY MAPPING CANVAS</span>
          <h1 className="text-[15px] font-semibold tracking-wide text-slate-100" id="graph-title">Persisted Relationship Graph</h1>
        </div>
        <span className="graph-status"><i /> PERSISTENCE CHANNEL IDLE</span>
      </header>
      <div className="graph-stage shadow-[inset_0_0_60px_rgba(0,0,0,0.45)]">
        <div ref={containerRef} className="cytoscape-container" aria-label="Empty relationship graph canvas" />
        {isEmpty && (
          <div className="graph-empty-state" aria-live="polite">
            <span className="target-reticle" aria-hidden="true" />
            <p>Awaiting target domain initialization loop...</p>
            <small>ZERO PERSISTED ENTITIES // ZERO RELATIONSHIPS</small>
          </div>
        )}
        <span className="coordinate coordinate-top">X: -- / Y: --</span>
        <span className="coordinate coordinate-bottom">GRAPH CORE // STANDBY</span>
      </div>
    </section>
  )
}
