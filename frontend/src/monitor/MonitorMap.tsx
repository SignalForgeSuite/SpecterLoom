import { Component, useCallback, useEffect, useMemo, useRef, useState, type ErrorInfo, type PointerEvent, type ReactNode, type WheelEvent } from 'react'
import ForceGraph3D from 'react-force-graph-3d'
import * as THREE from 'three'
import { useMonitor } from './MonitorContext'
import { EmptyObservationState } from './EmptyObservationState'
import type { EventObservation } from '../core/contracts'
import { EARTH_CAMERA_LATITUDE_LIMIT, geographicToCartesian, latitudeToWorld, longitudeBounds, longitudeToWorld, nearestWrappedWorldX, TILE_SIZE, uprightEarthCameraDirection, worldToLatitude, worldToLongitude } from './projection'
import { EARTH_FALLBACK_ATTRIBUTION, EARTH_GEOGRAPHY_ATTRIBUTION, EARTH_IMAGERY_URL, LAND_OUTLINES } from './earthGeography'
import { RenderGovernor } from './renderGovernor'
import { WorldOverlayHost } from './WorldOverlayHost'
import type { ScreenOverlay } from './overlayAllocation'
import { geoTileUrl, type GeoProviderManager, type GeoProviderStatus } from './geoProviders'
import type { MobilityTrack } from '../mobility/trackEngine'
import { clusterCenter, isFirmsCluster, markerTooltip, selectionTarget } from './mapInteraction'
const markerRadius = (item: EventObservation) => Math.min(13, Math.max(5, 5 + (typeof item.properties.magnitude === 'number' ? item.properties.magnitude : typeof item.properties.frp === 'number' ? Math.log10(item.properties.frp + 1) : 0)))

export function aircraftRenderObservation(track: MobilityTrack): EventObservation {
  const fix = track.latestSourceFix
  return { id: track.id, event_type: 'AIRCRAFT_TRACK', entity_type: 'AIRCRAFT', label: fix.callsign ?? fix.icao24 ?? fix.external_id, latitude: track.visualPosition.latitude, longitude: track.visualPosition.longitude, geometry: null, observed_at: fix.source_timestamp, source_updated_at: fix.source_timestamp, retrieved_at: fix.received_at, first_observed: fix.received_at, last_observed: fix.received_at, source_id: fix.source_id, source_record_id: fix.source_record_id, source_reference: fix.source_url, confidence: null, verification_state: 'SOURCE_REPORTED', freshness_state: track.status === 'LOST' ? 'STALE' : track.status, severity: null, status: track.status, properties: { heading: fix.heading, speed: fix.ground_speed, altitude: fix.altitude, provider: fix.provider, visual_mode: track.visualPosition.mode }, raw_evidence_ref: fix.source_url, evidence_hash: null, tags: ['AIRCRAFT'], case_links: [], cached_at: null, last_successful_refresh: null, source_health_at_cache: 'HEALTHY', cache_state: 'CURRENT' }
}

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

interface MapController { zoomIn: () => void; zoomOut: () => void; fit: () => void; reset?: () => void }
interface ProjectionProps { observations: EventObservation[]; selectedId: string | null; onSelect: (id: string) => void; controllerRef: React.MutableRefObject<MapController | null>; governor: RenderGovernor }
interface Map2DProps extends ProjectionProps { geoProviderManager: GeoProviderManager; geoProviderStatus: GeoProviderStatus }

function Map2D({ observations, selectedId, onSelect, controllerRef, governor, geoProviderManager, geoProviderStatus }: Map2DProps) {
  const { ref, size } = useContainerSize()
  const [view, setView] = useState({ longitude: 0, latitude: 15, zoom: 1 })
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<{ distance: number; zoom: number } | null>(null)
  const dragRelease = useRef<(() => void) | null>(null)
  const updateZoom = useCallback((delta: number) => setView(current => ({ ...current, zoom: Math.max(1, Math.min(7, current.zoom + delta)) })), [])
  const expandCluster = useCallback((items: readonly EventObservation[]) => {
    const center = clusterCenter(items)
    setView(current => ({ longitude: center?.longitude ?? current.longitude, latitude: center?.latitude ?? current.latitude, zoom: Math.min(7, current.zoom + 1) }))
    governor.requestFrame('camera-focus')
  }, [governor])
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
  const provider = geoProviderManager.getActiveProvider()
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
  const pointMarkers = useMemo(() => {
    const points = observations.filter(item => item.latitude !== null && item.longitude !== null)
    if (view.zoom >= 6) return points.map(item => ({ key: item.id, items: [item], left: nearestWrappedWorldX(item.longitude!, centerX, worldSize) - centerX + size.width / 2, top: latitudeToWorld(item.latitude!, worldSize) - centerY + size.height / 2 }))
    const bins = new Map<string, { items: EventObservation[]; left: number; top: number }>()
    for (const item of points) {
      const left = nearestWrappedWorldX(item.longitude!, centerX, worldSize) - centerX + size.width / 2
      const top = latitudeToWorld(item.latitude!, worldSize) - centerY + size.height / 2
      // Only dense FIRMS points aggregate; other sources and the selected event
      // retain individual interaction and truth semantics at every zoom.
      if (item.event_type !== 'THERMAL_DETECTION' || item.id === selectedId) {
        bins.set(`event:${item.id}`, { items: [item], left, top })
        continue
      }
      const key = `firms:${Math.floor(left / 48)}:${Math.floor(top / 48)}`
      const bin = bins.get(key)
      if (bin) {
        const count = bin.items.length
        bin.left = (bin.left * count + left) / (count + 1)
        bin.top = (bin.top * count + top) / (count + 1)
        bin.items.push(item)
      } else bins.set(key, { items: [item], left, top })
    }
    return [...bins].map(([key, value]) => ({ key, ...value }))
  }, [centerX, centerY, observations, selectedId, size, view.zoom, worldSize])
  const overlays = useMemo<ScreenOverlay[]>(() => pointMarkers.flatMap(marker => {
    const item = marker.items[0]
    if (item.id !== selectedId) return []
    return [{ id: `selected:${item.id}`, kind: 'label', priority: 'SELECTED_TRACKED', selected: true, x: marker.left, y: marker.top - 22, width: Math.min(240, Math.max(80, item.label.length * 7)), height: 24, label: item.label }]
  }), [pointMarkers, selectedId])
  const pan = (dx: number, dy: number) => setView(current => { const currentSize = TILE_SIZE * 2 ** current.zoom; const x = longitudeToWorld(current.longitude, currentSize) - dx; const y = Math.max(0, Math.min(currentSize, latitudeToWorld(current.latitude, currentSize) - dy)); return { ...current, longitude: worldToLongitude(((x % currentSize) + currentSize) % currentSize, currentSize), latitude: worldToLatitude(y, currentSize) } })
  const pointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const previous = pointers.current.get(event.pointerId); if (!previous) return
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const values = [...pointers.current.values()]
    if (values.length === 1) pan(event.clientX - previous.x, event.clientY - previous.y)
    if (values.length === 2) { const distance = Math.hypot(values[0].x - values[1].x, values[0].y - values[1].y); if (gesture.current && Math.abs(distance - gesture.current.distance) > 30) { updateZoom(distance > gesture.current.distance ? 1 : -1); gesture.current = { distance, zoom: view.zoom } } else if (!gesture.current) gesture.current = { distance, zoom: view.zoom } }
  }
  const endPointer = (pointerId: number) => { pointers.current.delete(pointerId); gesture.current = null; if (!pointers.current.size) { dragRelease.current?.(); dragRelease.current = null; governor.requestFrame('camera-focus') } }
  useEffect(() => () => { dragRelease.current?.(); dragRelease.current = null }, [])
  return <div ref={ref} className="geo-stage map-2d-stage" aria-label={`Interactive ${provider.label} event map`} onWheel={(event: WheelEvent<HTMLDivElement>) => { event.preventDefault(); updateZoom(event.deltaY < 0 ? 1 : -1); governor.requestFrame('camera-focus') }} onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY }); dragRelease.current ??= governor.acquireRenderHold('map-2d-drag') }} onPointerMove={pointerMove} onPointerUp={event => endPointer(event.pointerId)} onPointerCancel={event => endPointer(event.pointerId)}>
    <div className="map-tile-layer" aria-hidden="true">{tiles.map(tile => <img key={`${provider.id}:${tile.key}`} src={geoTileUrl(provider, view.zoom, tile.wrappedX, tile.y)} alt="" draggable={false} onLoad={() => geoProviderManager.reportTileSuccess(provider.id)} onError={() => geoProviderManager.reportTileFailure(provider.id)} style={{ left: tile.x * TILE_SIZE - centerX + size.width / 2, top: tile.y * TILE_SIZE - centerY + size.height / 2 }} />)}</div>
    {geoProviderStatus.message && <div className="base-layer-warning" role="status">{geoProviderStatus.message.toUpperCase()}</div>}
    <svg className="weather-polygons" width={size.width} height={size.height} aria-label="NWS alert polygons">{observations.flatMap(item => { const geometry = item.geometry as { type?: string; coordinates?: unknown } | null; if (item.event_type !== 'WEATHER_ALERT' || !geometry?.coordinates) return []; const polygons = geometry.type === 'MultiPolygon' ? geometry.coordinates as number[][][][] : [geometry.coordinates as number[][][]]; return polygons.flatMap((polygon, polygonIndex) => polygon.map((ring, ringIndex) => { const points = ring.map(([longitude, latitude]) => `${nearestWrappedWorldX(longitude, centerX, worldSize) - centerX + size.width / 2},${latitudeToWorld(latitude, worldSize) - centerY + size.height / 2}`).join(' '); return <polygon key={`${item.id}-${polygonIndex}-${ringIndex}`} points={points} className={`weather-polygon severity-${(item.severity ?? 'unknown').toLowerCase()}`} data-selected={item.id === selectedId} onPointerDown={event => event.stopPropagation()} onClick={() => onSelect(item.id)}><title>{item.label}</title></polygon> })) })}{observations.flatMap(item => { const geometry = item.geometry as { type?: string; coordinates?: unknown } | null; if (item.source_id !== 'drivebc-open511' || !geometry?.coordinates || !['LineString','MultiLineString'].includes(geometry.type ?? '')) return []; const lines = geometry.type === 'MultiLineString' ? geometry.coordinates as number[][][] : [geometry.coordinates as number[][]]; return lines.map((line, index) => <polyline key={`${item.id}-road-${index}`} points={line.map(([longitude, latitude]) => `${nearestWrappedWorldX(longitude, centerX, worldSize) - centerX + size.width / 2},${latitudeToWorld(latitude, worldSize) - centerY + size.height / 2}`).join(' ')} className="transport-line" data-selected={item.id === selectedId} onPointerDown={event => event.stopPropagation()} onClick={() => onSelect(item.id)}><title>{item.label}</title></polyline>) })}</svg>
    {pointMarkers.map(marker => { const item = marker.items[0]; const selected = item.id === selectedId; const clustered = isFirmsCluster(marker); const tooltip = markerTooltip(marker); const diameter = clustered ? Math.min(46, 24 + Math.log2(marker.items.length) * 3) : markerRadius(item) * 2; return <button key={marker.key} type="button" className={`geo-marker ${clustered ? 'firms-cluster' : ''} ${item.freshness_state === 'OFFLINE_CACHE' || item.cache_state === 'AVAILABLE' ? 'cached-marker' : ''}`} data-marker-kind={clustered ? 'cluster' : 'event'} data-tooltip={tooltip} data-selected={selected} style={{ left: marker.left, top: marker.top, width: diameter, height: diameter }} title={tooltip} aria-label={clustered ? `Cluster of ${marker.items.length} thermal detections. Click to zoom.` : `Select ${item.event_type.replaceAll('_', ' ').toLowerCase()}: ${item.label}`} onPointerDown={event => event.stopPropagation()} onPointerUp={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); clustered ? expandCluster(marker.items) : onSelect(item.id) }}>{clustered ? marker.items.length : null}</button> })}
    <WorldOverlayHost overlays={overlays} width={size.width} height={size.height} />
    <a className="map-attribution" href={provider.attributionUrl ?? undefined} target="_blank" rel="noopener noreferrer">{provider.attribution} · Data: USGS · NWS · NASA FIRMS · Hydro-Québec (Québec) · DriveBC (British Columbia)</a>
  </div>
}

interface GlobeNode { id: string; observation: EventObservation | null; fx: number; fy: number; fz: number; selected: boolean; kind: 'CONTEXT' | 'EVENT' | 'WEATHER'; count?: number }
const globePoint = (longitude: number, latitude: number, radius: number) => { const point = geographicToCartesian(longitude, latitude, radius); return new THREE.Vector3(point.x, point.y, point.z) }
const EARTH_DEFAULT_CAMERA = { x: 0, y: 55, z: 325 }
export const EARTH_MIN_POLAR_ANGLE = THREE.MathUtils.degToRad(90 - EARTH_CAMERA_LATITUDE_LIMIT)
export const EARTH_MAX_POLAR_ANGLE = THREE.MathUtils.degToRad(90 + EARTH_CAMERA_LATITUDE_LIMIT)

interface SpatialGraphHandle {
  cameraPosition: (position?: { x: number; y: number; z: number }, lookAt?: { x: number; y: number; z: number }, duration?: number) => { x: number; y: number; z: number }
  camera: () => { up: { set: (x: number, y: number, z: number) => void } }
  renderer: () => { setPixelRatio: (ratio: number) => void }
  controls: () => { minPolarAngle: number; maxPolarAngle: number; enablePan: boolean; screenSpacePanning: boolean; target: { set: (x: number, y: number, z: number) => void }; update: () => void; addEventListener: (name: string, listener: () => void) => void; removeEventListener: (name: string, listener: () => void) => void }
  refresh: () => void
}

function fallbackEarthTexture() {
  const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 512
  const context = canvas.getContext('2d'); if (!context) return null
  const ocean = context.createLinearGradient(0, 0, 0, canvas.height); ocean.addColorStop(0, '#102d3b'); ocean.addColorStop(.5, '#071d29'); ocean.addColorStop(1, '#102d3b'); context.fillStyle = ocean; context.fillRect(0, 0, canvas.width, canvas.height)
  context.strokeStyle = 'rgba(103,232,249,.12)'; context.lineWidth = 1
  for (let longitude = -180; longitude <= 180; longitude += 30) { const x = (longitude + 180) / 360 * canvas.width; context.beginPath(); context.moveTo(x, 0); context.lineTo(x, canvas.height); context.stroke() }
  for (let latitude = -60; latitude <= 60; latitude += 30) { const y = (90 - latitude) / 180 * canvas.height; context.beginPath(); context.moveTo(0, y); context.lineTo(canvas.width, y); context.stroke() }
  context.fillStyle = '#234b43'; context.strokeStyle = '#8cb6a2'; context.lineWidth = 2
  LAND_OUTLINES.forEach(ring => { context.beginPath(); ring.forEach(([longitude, latitude], index) => { const point = [(longitude + 180) / 360 * canvas.width, (90 - latitude) / 180 * canvas.height]; if (index === 0) context.moveTo(point[0], point[1]); else context.lineTo(point[0], point[1]) }); context.closePath(); context.fill(); context.stroke() })
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; return texture
}

function EarthContext(onImageryState: (available: boolean) => void) {
  const group = new THREE.Group()
  const fallback = fallbackEarthTexture()
  const material = new THREE.MeshPhongMaterial({ map: fallback ?? undefined, color: fallback ? 0xffffff : 0x173b48, shininess: 5, specular: new THREE.Color(0x183d4c) })
  group.add(new THREE.Mesh(new THREE.SphereGeometry(100, 64, 40), material))
  new THREE.TextureLoader().load(EARTH_IMAGERY_URL, (texture: { colorSpace: unknown; anisotropy: number }) => {
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = 4
    material.map = texture
    material.needsUpdate = true
    fallback?.dispose()
    onImageryState(true)
  }, undefined, () => onImageryState(false))
  group.add(new THREE.Mesh(new THREE.SphereGeometry(102.2, 48, 28), new THREE.MeshPhongMaterial({ color: 0x4cc9f0, side: THREE.BackSide, transparent: true, opacity: .09, depthWrite: false })))
  return group
}

function AbstractContext() {
  const group = new THREE.Group()
  group.add(new THREE.Mesh(new THREE.SphereGeometry(100, 24, 16), new THREE.MeshBasicMaterial({ color: 0x315866, wireframe: true, transparent: true, opacity: .55 })))
  ;[0x67e8f9, 0xfb923c, 0xa78bfa].forEach((color, axis) => { const points = [new THREE.Vector3(), new THREE.Vector3(axis === 0 ? 145 : 0, axis === 1 ? 145 : 0, axis === 2 ? 145 : 0)]; group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color, transparent: true, opacity: .75 }))) })
  ;[45, 75, 105].forEach(radius => group.add(new THREE.Mesh(new THREE.TorusGeometry(radius, .25, 6, 80), new THREE.MeshBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: .35 }))))
  return group
}

function weatherGeometry(item: EventObservation) {
  const geometry = item.geometry as { type?: string; coordinates?: unknown } | null; if (!geometry?.coordinates) return new THREE.Group()
  const polygons = geometry.type === 'MultiPolygon' ? geometry.coordinates as number[][][][] : [geometry.coordinates as number[][][]]
  const group = new THREE.Group(); polygons.forEach(polygon => polygon.forEach(ring => { const stride = Math.max(1, Math.ceil(ring.length / 128)); const points = ring.filter((point, index) => point.length >= 2 && (index % stride === 0 || index === ring.length - 1)).map(([longitude, latitude]) => globePoint(longitude, latitude, 102)); if (points.length > 1) group.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: .9 }))) }))
  return group
}

function Spatial3D({ observations, selectedId, onSelect, controllerRef, governor, abstract }: ProjectionProps & { abstract: boolean }) {
  const { ref, size } = useContainerSize()
  const graphRef = useRef<SpatialGraphHandle | null>(null)
  const [earthLod, setEarthLod] = useState(12)
  const [imageryAvailable, setImageryAvailable] = useState<boolean | null>(null)
  const contextObject = useMemo(() => abstract ? AbstractContext() : EarthContext(setImageryAvailable), [abstract])
  useEffect(() => () => {
    contextObject.traverse((object: any) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose()
        const materials = Array.isArray(object.material) ? object.material : [object.material]
        materials.forEach((material: any) => { material.map?.dispose?.(); material.dispose() })
      } else if (object instanceof THREE.Line) { object.geometry.dispose(); object.material.dispose() }
    })
  }, [contextObject])
  const nodes = useMemo(() => {
    const context: GlobeNode = { id: abstract ? 'abstract-context' : 'earth-context', observation: null, fx: 0, fy: 0, fz: 0, selected: false, kind: 'CONTEXT' }
    const pointItems = observations.filter(item => item.latitude !== null && item.longitude !== null)
    const eventGroups = new Map<string, EventObservation[]>()
    pointItems.forEach(item => {
      const clusterable = !abstract && earthLod > 0 && item.event_type === 'THERMAL_DETECTION' && item.id !== selectedId
      const key = clusterable ? `firms:${Math.floor(item.longitude! / earthLod)}:${Math.floor(item.latitude! / earthLod)}` : `event:${item.id}`
      eventGroups.set(key, [...(eventGroups.get(key) ?? []), item])
    })
    const events = [...eventGroups].map(([key, items]) => {
      const longitude = items.reduce((total, item) => total + item.longitude!, 0) / items.length
      const latitude = items.reduce((total, item) => total + item.latitude!, 0) / items.length
      const item = items[0]; const point = globePoint(longitude, latitude, abstract ? 112 + Math.min(24, Number(item.properties.depth_km ?? 0) / 20) : 103)
      return { id: key, observation: item, fx: point.x, fy: point.y, fz: point.z, selected: item.id === selectedId, kind: 'EVENT' as const, count: items.length }
    })
    const weather = abstract ? [] : observations.filter(item => item.event_type === 'WEATHER_ALERT' && item.geometry).map(item => ({ id: `weather-${item.id}`, observation: item, fx: 0, fy: 0, fz: 0, selected: item.id === selectedId, kind: 'WEATHER' as const }))
    return [context, ...weather, ...events]
  }, [abstract, earthLod, observations, selectedId])
  const cameraDistance = useRef(330)
  useEffect(() => { if (!abstract) setImageryAvailable(null) }, [abstract])
  const orientEarthCamera = useCallback(() => {
    if (abstract || !graphRef.current) return
    graphRef.current.camera().up.set(0, 1, 0)
    const controls = graphRef.current.controls()
    controls.enablePan = false
    controls.screenSpacePanning = false
    controls.minPolarAngle = EARTH_MIN_POLAR_ANGLE
    controls.maxPolarAngle = EARTH_MAX_POLAR_ANGLE
    controls.target.set(0, 0, 0)
    controls.update()
  }, [abstract])
  useEffect(() => {
    if (abstract || !graphRef.current) return
    const controls = graphRef.current.controls()
    let throttle: number | undefined
    const preserveNorthUp = () => {
      graphRef.current?.camera().up.set(0, 1, 0); controls.target.set(0, 0, 0)
      if (throttle === undefined) throttle = window.setTimeout(() => {
        throttle = undefined
        const camera = graphRef.current?.cameraPosition(); if (!camera) return
        const distance = Math.hypot(camera.x, camera.y, camera.z)
        setEarthLod(distance > 360 ? 12 : distance > 245 ? 6 : 0)
      }, 120)
    }
    controls.addEventListener('change', preserveNorthUp)
    return () => { controls.removeEventListener('change', preserveNorthUp); if (throttle !== undefined) window.clearTimeout(throttle) }
  }, [abstract, size.height, size.width])
  useEffect(() => governor.subscribe(() => graphRef.current?.refresh()), [governor])
  useEffect(() => {
    if (!graphRef.current) return
    // A 1.5 DPR cap materially reduces fill-rate in high-DPI split panes while
    // preserving readable labels and marker picking.
    graphRef.current.renderer().setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
  }, [abstract, size.height, size.width])
  const moveEarthCamera = useCallback((position: { x: number; y: number; z: number }, distance: number, duration: number) => {
    orientEarthCamera()
    const upright = uprightEarthCameraDirection(position)
    const direction = new THREE.Vector3(upright.x, upright.y, upright.z)
    cameraDistance.current = distance
    graphRef.current?.cameraPosition({ x: direction.x * distance, y: direction.y * distance, z: direction.z * distance }, { x: 0, y: 0, z: 0 }, duration)
  }, [orientEarthCamera])
  const resetEarth = useCallback(() => {
    cameraDistance.current = Math.hypot(EARTH_DEFAULT_CAMERA.x, EARTH_DEFAULT_CAMERA.y, EARTH_DEFAULT_CAMERA.z)
    orientEarthCamera()
    graphRef.current?.cameraPosition(EARTH_DEFAULT_CAMERA, { x: 0, y: 0, z: 0 }, 500)
  }, [orientEarthCamera])
  const fitEarthEvents = useCallback(() => {
    const points = observations.filter(item => item.latitude !== null && item.longitude !== null).map(item => globePoint(item.longitude!, item.latitude!, 1))
    if (!points.length) { resetEarth(); return }
    const center = points.reduce((sum, point) => sum.add(point), new THREE.Vector3())
    if (center.lengthSq() < .0001) { resetEarth(); return }
    center.normalize()
    const widestAngle = points.reduce((widest, point) => Math.max(widest, center.angleTo(point)), 0)
    moveEarthCamera(center, Math.max(190, Math.min(520, 190 + widestAngle * 165)), 500)
  }, [moveEarthCamera, observations, resetEarth])
  const zoom = useCallback((factor: number) => {
    cameraDistance.current = Math.max(150, Math.min(600, cameraDistance.current * factor))
    if (abstract) { graphRef.current?.cameraPosition({ x: 0, y: 0, z: cameraDistance.current }, { x: 0, y: 0, z: 0 }, 250); return }
    const current = graphRef.current?.cameraPosition()
    if (current) moveEarthCamera(current, cameraDistance.current, 250)
  }, [abstract, moveEarthCamera])
  useEffect(() => {
    controllerRef.current = abstract
      ? { zoomIn: () => zoom(.8), zoomOut: () => zoom(1.25), fit: () => { cameraDistance.current = 330; graphRef.current?.cameraPosition({ x: 0, y: 0, z: 330 }, { x: 0, y: 0, z: 0 }, 500) } }
      : { zoomIn: () => zoom(.8), zoomOut: () => zoom(1.25), fit: fitEarthEvents, reset: resetEarth }
    return () => { controllerRef.current = null }
  }, [abstract, controllerRef, fitEarthEvents, resetEarth, zoom])
  useEffect(() => { orientEarthCamera() }, [orientEarthCamera, size.height, size.width])
  useEffect(() => {
    if (abstract || !selectedId) return
    const selected = observations.find(item => item.id === selectedId && item.latitude !== null && item.longitude !== null)
    if (selected) moveEarthCamera(globePoint(selected.longitude!, selected.latitude!, 1), Math.min(cameraDistance.current, 225), 600)
  }, [abstract, moveEarthCamera, observations, selectedId])
  return <div ref={ref} className="geo-stage globe-stage" aria-label={abstract ? 'Interactive abstract 3D event projection' : 'Interactive geographic Earth globe event projection'}><ForceGraph3D<GlobeNode, never> ref={graphRef} width={size.width} height={size.height} graphData={{ nodes, links: [] }} backgroundColor="#030a0f" showNavInfo={false} enableNavigationControls controlType={abstract ? 'trackball' : 'orbit'} enableNodeDrag={false} cooldownTicks={0} d3AlphaDecay={1} nodeLabel={(node: GlobeNode) => node.count && node.count > 1 ? `${node.count} NASA FIRMS thermal detections` : node.observation?.label ?? ''} nodeThreeObject={(node: GlobeNode) => node.kind === 'CONTEXT' ? contextObject : node.kind === 'WEATHER' ? weatherGeometry(node.observation!) : undefined} nodeColor={(node: GlobeNode) => node.selected ? '#fff7ed' : node.observation?.freshness_state === 'OFFLINE_CACHE' ? '#fbbf24' : '#fb923c'} nodeOpacity={0.95} nodeVal={(node: GlobeNode) => node.kind !== 'EVENT' ? 0 : node.selected ? 4 : Math.max(.8, node.count && node.count > 1 ? 1.2 + Math.log2(node.count) : markerRadius(node.observation!) / 5)} onNodeClick={(node: GlobeNode) => { if (node.observation && (!node.count || node.count === 1)) onSelect(node.observation.id); else if (node.count && node.count > 1) zoom(.8) }} />{!abstract && imageryAvailable === false && <div className="base-layer-warning" role="status">BASE IMAGERY UNAVAILABLE · {EARTH_FALLBACK_ATTRIBUTION.toUpperCase()}</div>}<span className="globe-label">{abstract ? 'ABSTRACT 3D · CONCEPTUAL EVENT SPACE · X/Y/Z REFERENCE' : `EARTH GLOBE · WGS 84 · ${imageryAvailable === false ? EARTH_FALLBACK_ATTRIBUTION : EARTH_GEOGRAPHY_ATTRIBUTION}`}</span></div>
}

export function MonitorMap() {
  const { state, dispatch, visibleObservations: visible, aircraftTracks, geoProviderManager, geoProviderStatus } = useMonitor()
  const controllerRef = useRef<MapController | null>(null)
  const governorRef = useRef<RenderGovernor | null>(null)
  if (!governorRef.current) governorRef.current = new RenderGovernor()
  const governor = governorRef.current
  useEffect(() => { const visibility = () => governor.setHidden(document.hidden); document.addEventListener('visibilitychange', visibility); visibility(); return () => { document.removeEventListener('visibilitychange', visibility); governor.reset() } }, [governor])
  useEffect(() => governor.requestFrame('source-update'), [governor, visible])
  useEffect(() => governor.requestFrame('selection'), [governor, state.selectedObservationId])
  useEffect(() => governor.requestFrame('layer-toggle'), [governor, state.projection])
  const aircraft = useMemo<EventObservation[]>(() => state.enabledLayers.has('aircraft') ? aircraftTracks.filter(track => track.status !== 'LOST').map(aircraftRenderObservation) : [], [aircraftTracks, state.enabledLayers])
  const renderedObservations = useMemo(() => [...visible, ...aircraft], [aircraft, visible])
  const projectionProps = { observations: renderedObservations, selectedId: state.selectedTrackId ?? state.selectedObservationId, onSelect: (id: string) => { const item = renderedObservations.find(candidate => candidate.id === id); if (!item) return; dispatch(selectionTarget(item) === 'AIRCRAFT' ? { type: 'SELECT_TRACK', id } : { type: 'SELECT', id }) }, controllerRef, governor }
  const projectionModes = [{ id: '2D', label: '2D MAP' }, { id: 'ABSTRACT_3D', label: 'ABSTRACT 3D' }, { id: 'GLOBE', label: 'EARTH GLOBE' }] as const
  return <section className="monitor-panel monitor-map" aria-labelledby="monitor-map-title"><header><div className="monitor-panel-title"><span>GEOSPATIAL OPERATIONS · 2D MAP / ABSTRACT 3D / EARTH GLOBE</span><h2 id="monitor-map-title">Global Event Monitor</h2></div><div className="map-tools">{state.projection === '2D' && <label className="map-provider-select"><span>MAP STYLE</span><select aria-label="Map style" value={geoProviderStatus.activeProviderId} onChange={event => geoProviderManager.selectProvider(event.target.value as Parameters<typeof geoProviderManager.selectProvider>[0])}>{geoProviderManager.getProviders().map(provider => <option key={provider.id} value={provider.id} disabled={!provider.available}>{provider.label}{provider.available ? '' : ' — UNAVAILABLE (CREDENTIALS / BILLING / RENDERER REQUIRED)'}</option>)}</select></label>}<div className="projection-toggle" role="group" aria-label="Monitor projection mode">{projectionModes.map(({ id, label }) => <button key={id} title={`Switch to ${label}`} aria-pressed={state.projection === id} onClick={() => dispatch({ type: 'SET_PROJECTION', projection: id })}>{label}</button>)}</div><button onClick={() => controllerRef.current?.zoomIn()} aria-label="Zoom in">+</button><button onClick={() => controllerRef.current?.zoomOut()} aria-label="Zoom out">−</button>{state.projection === 'GLOBE' && <button onClick={() => controllerRef.current?.reset?.()} aria-label="Reset Earth globe to north-up global view">RESET</button>}<button onClick={() => controllerRef.current?.fit()} aria-label="Fit visible observations">FIT EVENTS</button></div></header><div className="monitor-map-stage"><ProjectionErrorBoundary>{state.projection === '2D' ? <Map2D {...projectionProps} geoProviderManager={geoProviderManager} geoProviderStatus={geoProviderStatus} /> : <Spatial3D {...projectionProps} abstract={state.projection === 'ABSTRACT_3D'} />}</ProjectionErrorBoundary>{visible.length === 0 && <EmptyObservationState compact />}</div></section>
}
