import cytoscape, { type Core } from 'cytoscape'
import { useEffect, useRef, useState } from 'react'
import type { Entity, TransformResult, TransformStatus } from '../api'

interface Props { result: TransformResult | null; status: TransformStatus; onSelectEntity: (entity: Entity) => void; view: '2D' | '3D'; onChangeView: (view: '2D' | '3D') => void }

function entityLabel(entity: Entity): string {
  if (entity.entity_type !== 'IMAGE' || !entity.attributes) return entity.value
  try { return (JSON.parse(entity.attributes) as { original_filename?: string }).original_filename ?? entity.value }
  catch { return entity.value }
}

export function GraphWorkspace({ result, status, onSelectEntity, view, onChangeView }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const cytoscapeRef = useRef<Core | null>(null)
  const selectionHandlerRef = useRef(onSelectEntity)
  const [isEmpty, setIsEmpty] = useState(true)
  selectionHandlerRef.current = onSelectEntity

  useEffect(() => {
    const container = containerRef.current
    if (!container || cytoscapeRef.current) return
    const graph = cytoscape({
      container, elements: [], minZoom: 0.25, maxZoom: 3, wheelSensitivity: 0.2,
      style: [
        { selector: 'node', style: { 'background-color': '#38bdf8', 'border-color': '#d8f3ff', 'border-width': 1, color: '#d8f3ff', label: 'data(label)', 'font-family': 'ui-monospace, SFMono-Regular, Menlo, monospace', 'font-size': 9, 'text-wrap': 'wrap', 'text-max-width': '120px' } },
        { selector: 'node[type = "DOMAIN"]', style: { 'background-color': '#e11d48', shape: 'diamond' } },
        { selector: 'node[type = "IP"]', style: { 'background-color': '#38bdf8', shape: 'ellipse' } },
        { selector: 'node[type = "HOST"]', style: { 'background-color': '#14b8a6', shape: 'round-rectangle' } },
        { selector: 'node[type = "DNS_RECORD"]', style: { 'background-color': '#a78bfa', shape: 'hexagon' } },
        { selector: 'node[type = "CERTIFICATE"]', style: { 'background-color': '#f59e0b', shape: 'tag', width: 24, height: 24 } },
        { selector: 'node[type = "BUSINESS"]', style: { 'background-color': '#f59e0b', shape: 'round-hexagon', width: 34, height: 34 } },
        { selector: 'node[type = "ADDRESS"]', style: { 'background-color': '#d6a34a', shape: 'rectangle', width: 30, height: 24 } },
        { selector: 'node[type = "LOCATION"]', style: { 'background-color': '#22c55e', shape: 'star', width: 32, height: 32 } },
        { selector: 'node[type = "PLACE"]', style: { 'background-color': '#10b981', shape: 'pentagon', width: 32, height: 32 } },
        { selector: 'node[type = "PERSON"]', style: { 'background-color': '#facc15', shape: 'ellipse', width: 36, height: 36 } },
        { selector: 'node[type = "EMAIL"]', style: { 'background-color': '#2dd4bf', shape: 'round-rectangle' } },
        { selector: 'node[type = "PHONE"]', style: { 'background-color': '#e879f9', shape: 'rectangle' } },
        { selector: 'node[type = "USERNAME"]', style: { 'background-color': '#8b5cf6', shape: 'hexagon' } },
        { selector: 'node[type = "IMAGE"]', style: { 'background-color': '#f43f5e', shape: 'round-rectangle', width: 40, height: 34 } },
        { selector: 'node:selected', style: { 'border-color': '#ffffff', 'border-width': 3 } },
        { selector: 'edge', style: { width: 1, 'line-color': '#264653', 'target-arrow-color': '#38bdf8', 'target-arrow-shape': 'triangle', 'curve-style': 'bezier', label: 'data(label)', color: '#78909c', 'font-size': 7 } },
      ],
    })
    cytoscapeRef.current = graph
    const updateEmptyState = () => setIsEmpty(graph.elements().empty())
    const selectNode = (event: cytoscape.EventObject) => selectionHandlerRef.current(event.target.data('entity') as Entity)
    graph.on('add remove', updateEmptyState)
    graph.on('tap', 'node', selectNode)
    const resizeGraph = () => graph.resize()
    const resizeObserver = new ResizeObserver(resizeGraph)
    resizeObserver.observe(container); window.addEventListener('resize', resizeGraph)
    return () => {
      window.removeEventListener('resize', resizeGraph); resizeObserver.disconnect()
      graph.off('add remove', updateEmptyState); graph.off('tap', 'node', selectNode); graph.destroy(); cytoscapeRef.current = null
    }
  }, [])

  useEffect(() => {
    const graph = cytoscapeRef.current
    if (!graph) return
    graph.elements().remove()
    if (!result) return
    graph.add([
      ...result.entities.map((entity) => ({ group: 'nodes' as const, data: { id: String(entity.id), label: entityLabel(entity), type: entity.entity_type, entity } })),
      ...result.relationships.map((relationship) => ({ group: 'edges' as const, data: { id: String(relationship.id), source: String(relationship.source_entity_id), target: String(relationship.target_entity_id), label: relationship.relationship_type } })),
    ])
    graph.layout({ name: 'cose', animate: false, fit: true, padding: 40 }).run()
  }, [result])

  return (
    <section className="graph-workspace relative z-10 overflow-hidden rounded-2xl border border-cyan-100/[0.14] bg-[#0a1220]/48 backdrop-blur-2xl shadow-[inset_0_1px_1px_rgba(255,255,255,0.10),0_18px_45px_rgba(0,0,0,0.5),0_0_24px_rgba(56,189,248,0.04)]" aria-labelledby="graph-title">
      <header className="panel-heading"><div><span className="eyebrow">ENTITY MAPPING CANVAS</span><h1 className="text-[15px] font-semibold tracking-wide text-slate-100" id="graph-title">Persisted Relationship Graph</h1></div><div className="graph-heading-controls"><div className="graph-view-toggle" role="group" aria-label="Graph renderer"><button type="button" aria-pressed={view === '2D'} onClick={() => onChangeView('2D')}>2D</button><button type="button" aria-pressed={view === '3D'} onClick={() => onChangeView('3D')}>3D</button></div><span className="graph-status"><i /> PERSISTENCE CHANNEL {status}</span></div></header>
      <div className="graph-stage shadow-[inset_0_0_60px_rgba(0,0,0,0.45)]">
        <div ref={containerRef} className="cytoscape-container" aria-label="Persisted DNS relationship graph" />
        {isEmpty && <div className="graph-empty-state" aria-live="polite"><span className="target-reticle" aria-hidden="true" /><p>Awaiting target domain initialization loop...</p><small>ZERO PERSISTED ENTITIES // ZERO RELATIONSHIPS</small></div>}
        <span className="coordinate coordinate-top">X: -- / Y: --</span><span className="coordinate coordinate-bottom">GRAPH CORE // {status}</span>
      </div>
    </section>
  )
}
