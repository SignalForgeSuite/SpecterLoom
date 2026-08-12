import { Component, useMemo, useState, type ErrorInfo, type ReactNode } from 'react'
import type { Entity, TransformResult, TransformStatus } from '../api'
import { locationMarkers, type LocationMarker } from '../utils/mapLocations'

export type WorkspaceView = '2D' | '3D' | 'MAP'
function viewportFor(markers: LocationMarker[]) {
  if (markers.length === 1) return { latitude: markers[0].latitude, longitude: markers[0].longitude, zoom: 12 }
  const lats = markers.map((marker) => marker.latitude), lons = markers.map((marker) => marker.longitude)
  const span = Math.max(Math.max(...lats) - Math.min(...lats), Math.max(...lons) - Math.min(...lons))
  return { latitude: (Math.min(...lats) + Math.max(...lats)) / 2, longitude: (Math.min(...lons) + Math.max(...lons)) / 2, zoom: Math.max(2, Math.min(11, Math.floor(Math.log2(180 / Math.max(span, .02))) - 1)) }
}

function project(latitude: number, longitude: number, zoom: number) {
  const scale = 256 * 2 ** zoom, bounded = Math.max(-85.0511, Math.min(85.0511, latitude)), sin = Math.sin(bounded * Math.PI / 180)
  return { x: (longitude + 180) / 360 * scale, y: (.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale }
}

class MapErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('SpecterLoom map render failure', error, info) }
  render() { return this.state.failed ? <div className="map-empty" role="alert"><strong>MAP RENDERER UNAVAILABLE</strong><span>Location evidence remains available in 2D and 3D.</span></div> : this.props.children }
}

interface Props { result: TransformResult | null; status: TransformStatus; selectedEntity: Entity | null; onSelectEntity: (entity: Entity) => void; view: WorkspaceView; onChangeView: (view: WorkspaceView) => void }

function MapCanvas({ markers, selectedEntity, onSelectEntity }: { markers: LocationMarker[]; selectedEntity: Entity | null; onSelectEntity: (entity: Entity) => void }) {
  const [tileFailure, setTileFailure] = useState(false), viewport = useMemo(() => viewportFor(markers), [markers]), center = project(viewport.latitude, viewport.longitude, viewport.zoom)
  const tiles: Array<{ x: number; y: number; left: number; top: number }> = [], centerTileX = Math.floor(center.x / 256), centerTileY = Math.floor(center.y / 256), tileCount = 2 ** viewport.zoom
  for (let oy = -3; oy <= 3; oy += 1) for (let ox = -4; ox <= 4; ox += 1) { const x = ((centerTileX + ox) % tileCount + tileCount) % tileCount, y = centerTileY + oy; if (y >= 0 && y < tileCount) tiles.push({ x, y, left: (centerTileX + ox) * 256 - center.x, top: y * 256 - center.y }) }
  return <div className="map-canvas" aria-label={`OpenStreetMap with ${markers.length} location markers`}>
    <div className="map-tiles">{tiles.map((tile) => <img key={`${tile.x}-${tile.y}`} src={`https://tile.openstreetmap.org/${viewport.zoom}/${tile.x}/${tile.y}.png`} alt="" draggable={false} style={{ left: `calc(50% + ${tile.left}px)`, top: `calc(50% + ${tile.top}px)` }} onError={() => setTileFailure(true)} />)}</div>
    {tileFailure && <div className="map-source-warning" role="status">MAP SOURCE UNAVAILABLE // LOCATION MARKERS REMAIN ACTIVE</div>}
    {markers.map((marker) => { const point = project(marker.latitude, marker.longitude, viewport.zoom), selected = selectedEntity?.id === marker.entity.id; return <button key={marker.entity.id} type="button" className="map-marker" data-selected={selected} style={{ left: `calc(50% + ${point.x - center.x}px)`, top: `calc(50% + ${point.y - center.y}px)` }} onClick={() => onSelectEntity(marker.entity)} aria-label={`Select location ${marker.entity.value}`}><i aria-hidden="true" />{selected && <span className="map-popup"><b>LOCATION</b><strong>{marker.entity.value}</strong><small>{marker.latitude.toFixed(6)}, {marker.longitude.toFixed(6)}</small>{marker.related.length > 0 && <em>RELATED<br />{marker.related.slice(0, 4).map((entity) => `${entity.entity_type}: ${entity.value}`).join('\n')}</em>}</span>}</button> })}
    <a className="map-attribution" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
  </div>
}

export function ViewToggle({ view, onChange }: { view: WorkspaceView; onChange: (view: WorkspaceView) => void }) { return <div className="graph-view-toggle" role="group" aria-label="Investigation visualization">{(['2D', '3D', 'MAP'] as const).map((mode) => <button key={mode} type="button" aria-pressed={view === mode} onClick={() => onChange(mode)}>{mode}</button>)}</div> }

export function MapWorkspace(props: Props) {
  const markers = useMemo(() => locationMarkers(props.result?.entities ?? [], props.result?.relationships ?? []), [props.result])
  return <section className="graph-workspace map-workspace relative z-10 overflow-hidden rounded-2xl" aria-labelledby="map-title"><header className="panel-heading"><div><span className="eyebrow">GEOSPATIAL EVIDENCE CANVAS</span><h1 id="map-title">Persisted Location Map</h1></div><div className="graph-heading-controls"><ViewToggle view={props.view} onChange={props.onChangeView} /><span className="graph-status"><i /> PERSISTENCE CHANNEL {props.status}</span></div></header><div className="graph-stage map-stage"><MapErrorBoundary>{markers.length ? <MapCanvas markers={markers} selectedEntity={props.selectedEntity} onSelectEntity={props.onSelectEntity} /> : <div className="map-empty"><strong>NO LOCATION ENTITIES IN THIS INVESTIGATION</strong><span>Add an ADDRESS / BUSINESS / PLACE and run GEOCODE.</span></div>}</MapErrorBoundary></div></section>
}
