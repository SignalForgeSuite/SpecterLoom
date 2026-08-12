import { Component, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from 'react'
import ForceGraph3D from 'react-force-graph-3d'
import type { Entity, Relationship, TransformResult, TransformStatus } from '../api'
import { ENTITY_VISUALS, entityTooltip, fullEntityLabel } from '../graph/entityVisuals'
import { EntityLegend } from './EntityLegend'

interface GraphNode {
  id: string
  name: string
  type: Entity['entity_type']
  entity: Entity
}

interface GraphLink {
  source: string
  target: string
  label: string
  relationship: Relationship
}

interface Props {
  result: TransformResult | null
  status: TransformStatus
  selectedEntity: Entity | null
  onSelectEntity: (entity: Entity) => void
  view: '2D' | '3D'
  onChangeView: (view: '2D' | '3D') => void
}

interface BoundaryProps { children: ReactNode }
interface BoundaryState { failed: boolean }

class Graph3DErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { failed: false }

  static getDerivedStateFromError(): BoundaryState { return { failed: true } }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('SpecterLoom 3D graph render failure', error, errorInfo)
  }

  render() {
    if (this.state.failed) {
      return <div className="graph-3d-error" role="alert">3D renderer unavailable. Switch back to 2D to continue.</div>
    }
    return this.props.children
  }
}

function Graph3DCanvas({ result, selectedEntity, onSelectEntity }: Pick<Props, 'result' | 'selectedEntity' | 'onSelectEntity'>) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 1, height: 1 })
  const [hoveredEntity, setHoveredEntity] = useState<Entity | null>(null)
  const selectedId = selectedEntity ? String(selectedEntity.id) : null

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const updateSize = () => setSize({ width: Math.max(container.clientWidth, 1), height: Math.max(container.clientHeight, 1) })
    updateSize()
    const observer = new ResizeObserver(updateSize)
    observer.observe(container)
    return () => observer.disconnect()
  }, [])

  const graphData = useMemo(() => ({
    nodes: result?.entities.map((entity): GraphNode => ({ id: String(entity.id), name: fullEntityLabel(entity), type: entity.entity_type, entity })) ?? [],
    links: result?.relationships.map((relationship): GraphLink => ({ source: String(relationship.source_entity_id), target: String(relationship.target_entity_id), label: relationship.relationship_type, relationship })) ?? [],
  }), [result])

  return (
    <div ref={containerRef} className="force-graph-container" aria-label="Persisted DNS relationship graph in 3D">
      {graphData.nodes.length > 0 && (
        <ForceGraph3D<GraphNode, GraphLink>
          width={size.width}
          height={size.height}
          graphData={graphData}
          backgroundColor="rgba(0,0,0,0)"
          nodeLabel={(node: GraphNode) => entityTooltip(node.entity)}
          nodeColor={(node: GraphNode) => ENTITY_VISUALS[node.type].color}
          nodeVal={(node: GraphNode) => ENTITY_VISUALS[node.type].size3D * (selectedId === node.id ? 1.75 : 1)}
          nodeOpacity={0.92}
          linkLabel={(link: GraphLink) => link.label}
          linkColor={() => 'rgba(103, 232, 249, 0.32)'}
          linkOpacity={0.5}
          linkWidth={0.8}
          linkDirectionalArrowLength={3}
          linkDirectionalArrowRelPos={1}
          enableNodeDrag
          enableNavigationControls
          showNavInfo={false}
          onNodeHover={(node: GraphNode | null) => setHoveredEntity(node?.entity ?? null)}
          onNodeClick={(node: GraphNode) => onSelectEntity(node.entity)}
        />
      )}
      {hoveredEntity && <div className="graph-3d-hover-label" role="tooltip"><strong>{hoveredEntity.entity_type}</strong><span>{fullEntityLabel(hoveredEntity)}</span></div>}
      {selectedEntity && <div className="graph-3d-selected-label" aria-live="polite"><small>SELECTED // {selectedEntity.entity_type}</small><strong>{fullEntityLabel(selectedEntity)}</strong></div>}
      {graphData.nodes.length === 0 && <div className="graph-empty-state" aria-live="polite"><span className="target-reticle" aria-hidden="true" /><p>Awaiting target domain initialization loop...</p><small>ZERO PERSISTED ENTITIES // ZERO RELATIONSHIPS</small></div>}
    </div>
  )
}

export function GraphWorkspace3D(props: Props) {
  return (
    <section className="graph-workspace relative z-10 overflow-hidden rounded-2xl border border-cyan-100/[0.14] bg-[#0a1220]/48 backdrop-blur-2xl shadow-[inset_0_1px_1px_rgba(255,255,255,0.10),0_18px_45px_rgba(0,0,0,0.5),0_0_24px_rgba(56,189,248,0.04)]" aria-labelledby="graph-title-3d">
      <header className="panel-heading"><div><span className="eyebrow">ENTITY MAPPING CANVAS</span><h1 className="text-[15px] font-semibold tracking-wide text-slate-100" id="graph-title-3d">Persisted Relationship Graph</h1></div><div className="graph-heading-controls"><div className="graph-view-toggle" role="group" aria-label="Graph renderer"><button type="button" aria-pressed={props.view === '2D'} onClick={() => props.onChangeView('2D')}>2D</button><button type="button" aria-pressed={props.view === '3D'} onClick={() => props.onChangeView('3D')}>3D</button></div><span className="graph-status"><i /> PERSISTENCE CHANNEL {props.status}</span></div></header>
      <div className="graph-stage graph-stage-3d shadow-[inset_0_0_60px_rgba(0,0,0,0.45)]">
        <Graph3DErrorBoundary><Graph3DCanvas result={props.result} selectedEntity={props.selectedEntity} onSelectEntity={props.onSelectEntity} /></Graph3DErrorBoundary>
        <EntityLegend />
        <span className="coordinate coordinate-top">3D FORCE SPACE</span><span className="coordinate coordinate-bottom">GRAPH CORE // {props.status}</span>
      </div>
    </section>
  )
}
