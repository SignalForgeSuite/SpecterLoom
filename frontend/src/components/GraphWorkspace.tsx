import cytoscape, { type Core } from 'cytoscape'
import { useEffect, useRef, useState } from 'react'
import type { Entity, TransformResult, TransformStatus } from '../api'
import { compactEntityLabel, ENTITY_TYPES, ENTITY_VISUALS, entityTooltip } from '../graph/entityVisuals'
import { EntityLegend } from './EntityLegend'

interface Props { result: TransformResult | null; status: TransformStatus; selectedEntity: Entity | null; onSelectEntity: (entity: Entity) => void; view: '2D' | '3D'; onChangeView: (view: '2D' | '3D') => void }

export function GraphWorkspace({ result, status, selectedEntity, onSelectEntity, view, onChangeView }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const cytoscapeRef = useRef<Core | null>(null)
  const selectionHandlerRef = useRef(onSelectEntity)
  const [isEmpty, setIsEmpty] = useState(true)
  const [hovered, setHovered] = useState<{ text: string; x: number; y: number } | null>(null)
  selectionHandlerRef.current = onSelectEntity

  useEffect(() => {
    const container = containerRef.current
    if (!container || cytoscapeRef.current) return
    const graph = cytoscape({
      container, elements: [], minZoom: 0.25, maxZoom: 3, wheelSensitivity: 0.2,
      style: [
        { selector: 'node', style: { 'background-color': '#38bdf8', 'border-color': '#d8f3ff', 'border-width': 1, color: '#e2f7ff', label: 'data(label)', 'font-family': 'ui-monospace, SFMono-Regular, Menlo, monospace', 'font-size': 9, 'font-weight': 500, 'text-wrap': 'wrap', 'text-max-width': '105px', 'text-margin-y': 8, 'text-valign': 'bottom', 'text-background-color': '#07111d', 'text-background-opacity': 0.78, 'text-background-padding': '2px', 'text-border-opacity': 0 } },
        ...ENTITY_TYPES.map((type) => ({ selector: `node[type = "${type}"]`, style: { 'background-color': ENTITY_VISUALS[type].color, shape: ENTITY_VISUALS[type].shape2D } })),
        { selector: 'node:selected', style: { 'border-color': '#ffffff', 'border-width': 4, 'underlay-color': '#67e8f9', 'underlay-opacity': 0.34, 'underlay-padding': 9, 'font-size': 11, 'font-weight': 700, 'text-background-opacity': 0.95, 'z-index': 999 } },
        { selector: 'edge', style: { width: 1, 'line-color': '#264653', 'target-arrow-color': '#38bdf8', 'target-arrow-shape': 'triangle', 'curve-style': 'bezier', label: 'data(label)', color: '#8ca3ae', 'font-size': 7, 'text-background-color': '#07111d', 'text-background-opacity': 0.78, 'text-background-padding': '2px', 'text-rotation': 'autorotate' } },
        { selector: 'edge:selected, edge.hover', style: { width: 2, 'line-color': '#67e8f9', color: '#d8f8ff', 'font-size': 9, 'text-background-opacity': 0.95 } },
      ],
    })
    cytoscapeRef.current = graph
    const updateEmptyState = () => setIsEmpty(graph.elements().empty())
    const selectNode = (event: cytoscape.EventObject) => selectionHandlerRef.current(event.target.data('entity') as Entity)
    graph.on('add remove', updateEmptyState)
    graph.on('tap', 'node', selectNode)
    graph.on('mouseover', 'edge', (event) => event.target.addClass('hover'))
    graph.on('mouseout', 'edge', (event) => event.target.removeClass('hover'))
    graph.on('mouseover', 'node', (event) => { const position = event.target.renderedPosition(); setHovered({ text: entityTooltip(event.target.data('entity') as Entity), x: position.x, y: position.y }) })
    graph.on('mouseout', 'node', () => setHovered(null))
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
      ...result.entities.map((entity) => ({ group: 'nodes' as const, data: { id: String(entity.id), label: compactEntityLabel(entity), type: entity.entity_type, entity } })),
      ...result.relationships.map((relationship) => ({ group: 'edges' as const, data: { id: String(relationship.id), source: String(relationship.source_entity_id), target: String(relationship.target_entity_id), label: relationship.relationship_type } })),
    ])
    graph.layout({ name: 'cose', animate: false, fit: true, padding: 58, idealEdgeLength: 110, nodeRepulsion: 7200, nodeOverlap: 18, componentSpacing: 85 }).run()
  }, [result])

  useEffect(() => {
    const graph = cytoscapeRef.current
    if (!graph) return
    graph.$(':selected').unselect()
    if (selectedEntity) graph.getElementById(String(selectedEntity.id)).select()
  }, [selectedEntity, result])

  return (
    <section className="graph-workspace relative z-10 overflow-hidden rounded-2xl border border-cyan-100/[0.14] bg-[#0a1220]/48 backdrop-blur-2xl shadow-[inset_0_1px_1px_rgba(255,255,255,0.10),0_18px_45px_rgba(0,0,0,0.5),0_0_24px_rgba(56,189,248,0.04)]" aria-labelledby="graph-title">
      <header className="panel-heading"><div><span className="eyebrow">ENTITY MAPPING CANVAS</span><h1 className="text-[15px] font-semibold tracking-wide text-slate-100" id="graph-title">Persisted Relationship Graph</h1></div><div className="graph-heading-controls"><div className="graph-view-toggle" role="group" aria-label="Graph renderer"><button type="button" aria-pressed={view === '2D'} onClick={() => onChangeView('2D')}>2D</button><button type="button" aria-pressed={view === '3D'} onClick={() => onChangeView('3D')}>3D</button></div><span className="graph-status"><i /> PERSISTENCE CHANNEL {status}</span></div></header>
      <div className="graph-stage shadow-[inset_0_0_60px_rgba(0,0,0,0.45)]">
        <div ref={containerRef} className="cytoscape-container" aria-label="Persisted DNS relationship graph" />
        <EntityLegend />
        {hovered && <div className="graph-node-tooltip" style={{ left: hovered.x, top: hovered.y }} role="tooltip">{hovered.text}</div>}
        {isEmpty && <div className="graph-empty-state" aria-live="polite"><span className="target-reticle" aria-hidden="true" /><p>Awaiting target domain initialization loop...</p><small>ZERO PERSISTED ENTITIES // ZERO RELATIONSHIPS</small></div>}
        <span className="coordinate coordinate-top">X: -- / Y: --</span><span className="coordinate coordinate-bottom">GRAPH CORE // {status}</span>
      </div>
    </section>
  )
}
