import { Component, useCallback, useEffect, useMemo, useRef, useState, type ErrorInfo, type PointerEvent, type ReactNode, type WheelEvent } from 'react'
import ForceGraph3D from 'react-force-graph-3d'
import { useMonitor } from './MonitorContext'
import { filteredObservations } from './store'
import type { EventObservation } from '../core/contracts'
import { latitudeToWorld, longitudeBounds, longitudeToWorld, nearestWrappedWorldX, TILE_SIZE, worldToLatitude, worldToLongitude } from './projection'
const markerRadius = (item: EventObservation) => Math.min(13, Math.max(5, 5 + (typeof item.properties.magnitude === 'number' ? item.properties.magnitude : 0)))

class ProjectionErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('Geospatial projection render failure', error, info) }
  render() { return this.state.failed ? <div className="map-empty-overlay" role="alert"><b>GEOSPATIAL RENDERER UNAVAILABLE</b><span>Observations remain available in the timeline and inspector.</span></div> : this.props.children }
}

function useContainerSize() {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 1, height: 1 })
  useEffect(() => { const element = ref.current; if (!element) return; const update = () => setSize({ width: Math.max(1, element.clientWidth), height: Math.max(1, element.clientHeight) }); update(); const observer = new ResizeObserver(update); observer.observe(element); return () => observer.disconnect() }, [])
  return { ref, size }
}

interface MapController { zoomIn: () => void; zoomOut: () => void; fit: () => void }
interface ProjectionProps { observations: EventObservation[]; selectedId: string | null; onSelect: (id: string) => void; controllerRef: React.MutableRefObject<MapController | null> }

function Map2D({ observations, selectedId, onSelect, controllerRef }: ProjectionProps) {
  const { ref, size } = useContainerSize()
  const [view, setView] = useState({ longitude: 0, latitude: 15, zoom: 1 })
  const [tileFailed, setTileFailed] = useState(false)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<{ distance: number; zoom: number } | null>(null)
  const updateZoom = useCallback((delta: number) => setView(current => ({ ...current, zoom: Math.max(1, Math.min(7, current.zoom + delta)) })), [])
  const fit = useCallback(() => {
    if (!observations.length) { setView({ longitude: 0, latitude: 15, zoom: 1 }); return }
    const latitudes = observations.map(item => item.latitude!).filter(Number.isFinite)
    if (!latitudes.length) { setView({ longitude: -98, latitude: 38, zoom: 3 }); return }
    const longitudes = observations.map(item => item.longitude!).filter(Number.isFinite)
    const latitude = (Math.min(...latitudes) + Math.max(...latitudes)) / 2
    const longitudeArc = longitudeBounds(longitudes)
    const longitude = longitudeArc.center
    const span = Math.max(Math.max(...latitudes) - Math.min(...latitudes), longitudeArc.span / 2, 1)
    setView({ latitude, longitude, zoom: Math.max(1, Math.min(6, Math.floor(Math.log2(300 / span)))) })
  }, [observations])
  useEffect(() => { controllerRef.current = { zoomIn: () => updateZoom(1), zoomOut: () => updateZoom(-1), fit }; return () => { controllerRef.current = null } }, [controllerRef, fit, updateZoom])
  const worldSize = TILE_SIZE * 2 ** view.zoom
  const centerX = longitudeToWorld(view.longitude, worldSize)
  const centerY = latitudeToWorld(view.latitude, worldSize)
  const tiles = useMemo(() => {
    const result: Array<{ x: number; y: number; wrappedX: number; key: string }> = []
    const minimumX = Math.floor((centerX - size.width / 2) / TILE_SIZE) - 1
    const maximumX = Math.floor((centerX + size.width / 2) / TILE_SIZE) + 1
    const minimumY = Math.max(0, Math.floor((centerY - size.height / 2) / TILE_SIZE) - 1)
    const maximumY = Math.min(2 ** view.zoom - 1, Math.floor((centerY + size.height / 2) / TILE_SIZE) + 1)
    for (let y = minimumY; y <= maximumY; y += 1) for (let x = minimumX; x <= maximumX; x += 1) { const wrappedX = ((x % 2 ** view.zoom) + 2 ** view.zoom) % 2 ** view.zoom; result.push({ x, y, wrappedX, key: `${view.zoom}/${x}/${y}` }) }
    return result
  }, [centerX, centerY, size, view.zoom])
  const pan = (dx: number, dy: number) => setView(current => { const currentSize = TILE_SIZE * 2 ** current.zoom; const x = longitudeToWorld(current.longitude, currentSize) - dx; const y = Math.max(0, Math.min(currentSize, latitudeToWorld(current.latitude, currentSize) - dy)); return { ...current, longitude: worldToLongitude(((x % currentSize) + currentSize) % currentSize, currentSize), latitude: worldToLatitude(y, currentSize) } })
  const pointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const previous = pointers.current.get(event.pointerId); if (!previous) return
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const values = [...pointers.current.values()]
    if (values.length === 1) pan(event.clientX - previous.x, event.clientY - previous.y)
    if (values.length === 2) { const distance = Math.hypot(values[0].x - values[1].x, values[0].y - values[1].y); if (gesture.current && Math.abs(distance - gesture.current.distance) > 30) { updateZoom(distance > gesture.current.distance ? 1 : -1); gesture.current = { distance, zoom: view.zoom } } else if (!gesture.current) gesture.current = { distance, zoom: view.zoom } }
  }
  return <div ref={ref} className="geo-stage map-2d-stage" aria-label="Interactive OpenStreetMap event map" onWheel={(event: WheelEvent<HTMLDivElement>) => { event.preventDefault(); updateZoom(event.deltaY < 0 ? 1 : -1) }} onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY }) }} onPointerMove={pointerMove} onPointerUp={event => { pointers.current.delete(event.pointerId); gesture.current = null }} onPointerCancel={event => { pointers.current.delete(event.pointerId); gesture.current = null }}>
    <div className="map-tile-layer" aria-hidden="true">{tiles.map(tile => <img key={tile.key} src={`https://tile.openstreetmap.org/${view.zoom}/${tile.wrappedX}/${tile.y}.png`} alt="" draggable={false} onError={() => setTileFailed(true)} style={{ left: tile.x * TILE_SIZE - centerX + size.width / 2, top: tile.y * TILE_SIZE - centerY + size.height / 2 }} />)}</div>
    {tileFailed && <div className="base-layer-warning" role="status">MAP BASE LAYER UNAVAILABLE · OBSERVATIONS REMAIN INTERACTIVE</div>}
    <svg className="weather-polygons" width={size.width} height={size.height} aria-label="NWS alert polygons">{observations.flatMap(item => { const geometry = item.geometry as { type?: string; coordinates?: unknown } | null; if (item.event_type !== 'WEATHER_ALERT' || !geometry?.coordinates) return []; const polygons = geometry.type === 'MultiPolygon' ? geometry.coordinates as number[][][][] : [geometry.coordinates as number[][][]]; return polygons.flatMap((polygon, polygonIndex) => polygon.map((ring, ringIndex) => { const points = ring.map(([longitude, latitude]) => `${nearestWrappedWorldX(longitude, centerX, worldSize) - centerX + size.width / 2},${latitudeToWorld(latitude, worldSize) - centerY + size.height / 2}`).join(' '); return <polygon key={`${item.id}-${polygonIndex}-${ringIndex}`} points={points} className={`weather-polygon severity-${(item.severity ?? 'unknown').toLowerCase()}`} data-selected={item.id === selectedId} onPointerDown={event => event.stopPropagation()} onClick={() => onSelect(item.id)}><title>{item.label}</title></polygon> })) })}</svg>
    {observations.filter(item => item.latitude !== null && item.longitude !== null).map(item => { const left = nearestWrappedWorldX(item.longitude!, centerX, worldSize) - centerX + size.width / 2; const top = latitudeToWorld(item.latitude!, worldSize) - centerY + size.height / 2; const selected = item.id === selectedId; return <button key={item.id} type="button" className={`geo-marker ${item.freshness_state === 'OFFLINE_CACHE' || item.cache_state === 'AVAILABLE' ? 'cached-marker' : ''}`} data-selected={selected} style={{ left, top, width: markerRadius(item) * 2, height: markerRadius(item) * 2 }} title={item.label} aria-label={`Select earthquake: ${item.label}`} onPointerDown={event => event.stopPropagation()} onClick={() => onSelect(item.id)} /> })}
    <a className="map-attribution" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors · Data: USGS · NWS</a>
  </div>
}

interface GlobeNode { id: string; observation: EventObservation | null; fx: number; fy: number; fz: number; selected: boolean; kind: 'EARTH' | 'GRID' | 'EVENT' }
function Globe3D({ observations, selectedId, onSelect, controllerRef, abstract = false }: ProjectionProps & { abstract?: boolean }) {
  const { ref, size } = useContainerSize()
  const graphRef = useRef<{ cameraPosition: (position?: { x: number; y: number; z: number }, lookAt?: { x: number; y: number; z: number }, duration?: number) => { x: number; y: number; z: number } } | null>(null)
  const nodes = useMemo(() => {
    const grid: GlobeNode[] = []
    for (let latitude = -75; latitude <= 75; latitude += 15) for (let longitude = -180; longitude < 180; longitude += 15) { const phi = (90 - latitude) * Math.PI / 180; const theta = (longitude + 180) * Math.PI / 180; grid.push({ id: `grid-${latitude}-${longitude}`, observation: null, fx: -100.5 * Math.sin(phi) * Math.cos(theta), fy: 100.5 * Math.cos(phi), fz: 100.5 * Math.sin(phi) * Math.sin(theta), selected: false, kind: 'GRID' }) }
    const context = abstract ? [] : [{ id: 'earth', observation: null, fx: 0, fy: 0, fz: 0, selected: false, kind: 'EARTH' as const }, ...grid]
    return [...context, ...observations.filter(item => item.latitude !== null && item.longitude !== null).map(item => { const phi = (90 - item.latitude!) * Math.PI / 180; const theta = (item.longitude! + 180) * Math.PI / 180; const radius = 103; return { id: item.id, observation: item, fx: -radius * Math.sin(phi) * Math.cos(theta), fy: radius * Math.cos(phi), fz: radius * Math.sin(phi) * Math.sin(theta), selected: item.id === selectedId, kind: 'EVENT' as const } })]
  }, [abstract, observations, selectedId])
  const cameraDistance = useRef(330)
  const zoom = useCallback((factor: number) => { cameraDistance.current = Math.max(150, Math.min(600, cameraDistance.current * factor)); graphRef.current?.cameraPosition({ x: 0, y: 0, z: cameraDistance.current }, { x: 0, y: 0, z: 0 }, 250) }, [])
  useEffect(() => { controllerRef.current = { zoomIn: () => zoom(.8), zoomOut: () => zoom(1.25), fit: () => { cameraDistance.current = 330; graphRef.current?.cameraPosition({ x: 0, y: 0, z: 330 }, { x: 0, y: 0, z: 0 }, 500) } }; return () => { controllerRef.current = null } }, [controllerRef, zoom])
  return <div ref={ref} className="geo-stage globe-stage" aria-label={abstract ? 'Interactive abstract 3D event projection' : 'Interactive Earth globe event projection'}><ForceGraph3D<GlobeNode, never> ref={graphRef} width={size.width} height={size.height} graphData={{ nodes, links: [] }} backgroundColor="#030a0f" showNavInfo={false} enableNavigationControls enableNodeDrag={false} cooldownTicks={0} d3AlphaDecay={1} nodeLabel={(node: GlobeNode) => node.observation?.label ?? ''} nodeColor={(node: GlobeNode) => node.kind === 'EARTH' ? '#102630' : node.kind === 'GRID' ? 'rgba(82,118,128,.5)' : node.selected ? '#fff7ed' : node.observation?.freshness_state === 'OFFLINE_CACHE' ? '#fbbf24' : '#fb923c'} nodeOpacity={0.9} nodeVal={(node: GlobeNode) => node.kind === 'EARTH' ? 15625 : node.kind === 'GRID' ? .025 : node.selected ? 4 : Math.max(.8, markerRadius(node.observation!) / 5)} onNodeClick={(node: GlobeNode) => { if (node.observation) onSelect(node.id) }} /><span className="globe-label">{abstract ? 'ABSTRACT EVENT SPACE · DRAG TO ROTATE' : 'EARTH GLOBE · WGS 84 · DRAG TO ROTATE'}</span></div>
}

export function MonitorMap() {
  const { state, dispatch } = useMonitor()
  const visible = useMemo(() => filteredObservations(state), [state])
  const controllerRef = useRef<MapController | null>(null)
  const projectionProps = { observations: visible, selectedId: state.selectedObservationId, onSelect: (id: string) => dispatch({ type: 'SELECT', id }), controllerRef }
  const projectionModes = [{ id: '2D', label: '2D MAP' }, { id: 'ABSTRACT_3D', label: 'ABSTRACT 3D' }, { id: 'GLOBE', label: 'EARTH GLOBE' }] as const
  return <section className="monitor-panel monitor-map" aria-labelledby="monitor-map-title"><header><div className="monitor-panel-title"><span>GEOSPATIAL OPERATIONS · USGS + NWS</span><h2 id="monitor-map-title">Global Event Monitor</h2></div><div className="map-tools"><div className="projection-toggle" role="group" aria-label="Monitor projection mode">{projectionModes.map(({ id, label }) => <button key={id} title={`Switch to ${label}`} aria-pressed={state.projection === id} onClick={() => dispatch({ type: 'SET_PROJECTION', projection: id })}>{label}</button>)}</div><button onClick={() => controllerRef.current?.zoomIn()} aria-label="Zoom in">+</button><button onClick={() => controllerRef.current?.zoomOut()} aria-label="Zoom out">−</button><button onClick={() => controllerRef.current?.fit()} aria-label="Reset and fit earthquake observations">FIT EVENTS</button></div></header><div className="monitor-map-stage"><ProjectionErrorBoundary>{state.projection === '2D' ? <Map2D {...projectionProps} /> : <Globe3D {...projectionProps} abstract={state.projection === 'ABSTRACT_3D'} />}</ProjectionErrorBoundary>{visible.length === 0 && <div className="map-empty-overlay"><b>NO EVENTS IN VIEW</b><span>{state.observations.length ? 'Adjust the active filters.' : 'Refresh feeds to retrieve observations.'}</span></div>}</div></section>
}
