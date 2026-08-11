import { Component, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from 'react'
import ForceGraph3D from 'react-force-graph-3d'
import type { Entity, Relationship, TransformResult, TransformStatus } from '../api'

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

const NODE_COLORS: Record<Entity['entity_type'], string> = {
  IMAGE: '#f43f5e',
  PERSON: '#facc15',
  EMAIL: '#2dd4bf',
  PHONE: '#e879f9',
  USERNAME: '#8b5cf6',
  DOMAIN: '#e11d48',
  IP: '#38bdf8',
  HOST: '#14b8a6',
  DNS_RECORD: '#a78bfa',
  CERTIFICATE: '#f59e0b',
  SOURCE: '#94a3b8',
  NETWORK: '#f59e0b',
  ASN: '#fb923c',
  ORGANIZATION: '#facc15',
  REGISTRAR: '#c084fc',
  BUSINESS: '#f59e0b',
  ADDRESS: '#d6a34a',
  LOCATION: '#22c55e',
  PLACE: '#10b981',
}

function entityLabel(entity: Entity): string {
  if (entity.entity_type !== 'IMAGE' || !entity.attributes) return entity.value
  try { return (JSON.parse(entity.attributes) as { original_filename?: string }).original_filename ?? entity.value }
  catch { return entity.value }
}

function Graph3DCanvas({ result, onSelectEntity }: Pick<Props, 'result' | 'onSelectEntity'>) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 1, height: 1 })
  const [selectedId, setSelectedId] = useState<string | null>(null)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const updateSize = () => setSize({ width: Math.max(container.clientWidth, 1), height: Math.max(container.clientHeight, 1) })
    updateSize()
    const observer = new ResizeObserver(updateSize)
    observer.observe(container)
    return () => observer.disconnect()
  }, [])

  useEffect(() => { setSelectedId(null) }, [result])

  const graphData = useMemo(() => ({
    nodes: result?.entities.map((entity): GraphNode => ({ id: String(entity.id), name: entityLabel(entity), type: entity.entity_type, entity })) ?? [],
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
          nodeLabel={(node: GraphNode) => `${node.type}: ${node.name}`}
          nodeColor={(node: GraphNode) => selectedId === node.id ? '#ffffff' : NODE_COLORS[node.type]}
          nodeVal={(node: GraphNode) => node.type === 'IMAGE' ? 7 : node.type === 'DOMAIN' ? 7 : node.type === 'BUSINESS' ? 6 : node.type === 'LOCATION' || node.type === 'PLACE' ? 5 : node.type === 'DNS_RECORD' ? 2.5 : node.type === 'CERTIFICATE' ? 3 : 4}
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
          onNodeClick={(node: GraphNode) => { setSelectedId(node.id); onSelectEntity(node.entity) }}
        />
      )}
      {graphData.nodes.length === 0 && <div className="graph-empty-state" aria-live="polite"><span className="target-reticle" aria-hidden="true" /><p>Awaiting target domain initialization loop...</p><small>ZERO PERSISTED ENTITIES // ZERO RELATIONSHIPS</small></div>}
    </div>
  )
}

export function GraphWorkspace3D(props: Props) {
  return (
    <section className="graph-workspace relative z-10 overflow-hidden rounded-2xl border border-cyan-100/[0.14] bg-[#0a1220]/48 backdrop-blur-2xl shadow-[inset_0_1px_1px_rgba(255,255,255,0.10),0_18px_45px_rgba(0,0,0,0.5),0_0_24px_rgba(56,189,248,0.04)]" aria-labelledby="graph-title-3d">
      <header className="panel-heading"><div><span className="eyebrow">ENTITY MAPPING CANVAS</span><h1 className="text-[15px] font-semibold tracking-wide text-slate-100" id="graph-title-3d">Persisted Relationship Graph</h1></div><div className="graph-heading-controls"><div className="graph-view-toggle" role="group" aria-label="Graph renderer"><button type="button" aria-pressed={props.view === '2D'} onClick={() => props.onChangeView('2D')}>2D</button><button type="button" aria-pressed={props.view === '3D'} onClick={() => props.onChangeView('3D')}>3D</button></div><span className="graph-status"><i /> PERSISTENCE CHANNEL {props.status}</span></div></header>
      <div className="graph-stage graph-stage-3d shadow-[inset_0_0_60px_rgba(0,0,0,0.45)]">
        <Graph3DErrorBoundary><Graph3DCanvas result={props.result} onSelectEntity={props.onSelectEntity} /></Graph3DErrorBoundary>
        <span className="coordinate coordinate-top">3D FORCE SPACE</span><span className="coordinate coordinate-bottom">GRAPH CORE // {props.status}</span>
      </div>
    </section>
  )
}
