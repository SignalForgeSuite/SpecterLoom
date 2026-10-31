import { useEffect, useMemo, useRef, useState, type PointerEvent, type WheelEvent } from 'react'
import { Camera, CloudSun, ExternalLink, MapPin, RefreshCw, ShieldCheck, LocateFixed, Copy } from 'lucide-react'
import { getCameraAtlas, fetchOfficialCameraSnapshot, type AtlasPoint, type AtlasResponse } from '../api'

const initial = { lat: 32.82, lon: -97.20, zoom: 9 }
const TILE = 256
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n))
function mercator(lat: number, lon: number, zoom: number): [number,number] {
  const scale = TILE * 2 ** zoom
  const clampedLat = clamp(lat, -85.0511, 85.0511)
  const sin = Math.sin(clampedLat * Math.PI / 180)
  return [(lon + 180) / 360 * scale, (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale]
}
const catalog = [
  { id: 'txdot', title: 'TxDOT Public Camera Viewer', url: 'https://www.txdot.gov/discover/live-traffic-cameras.html', label: 'OFFICIAL VIEWER' },
  { id: 'faa', title: 'FAA Weather Camera Catalog', url: 'https://weathercams.faa.gov/', label: 'EXTERNAL CATALOG' },
  { id: 'osm', title: 'OpenStreetMap ALPR Documentation', url: 'https://wiki.openstreetmap.org/wiki/Tag:surveillance:type%3DALPR', label: 'COMMUNITY MAPPING' },
]
export function CameraAtlas() {
  const [data, setData] = useState<AtlasResponse | null>(null)
  const [error, setError] = useState('')
  const [stillUrl, setStillUrl] = useState<string | null>(null)
  const [stillError, setStillError] = useState('')
  const [stillBusy, setStillBusy] = useState(false)
  const [busy, setBusy] = useState(false)
  const refreshSequence = useRef(0)
  const [traffic, setTraffic] = useState(true)
  const [alpr, setAlpr] = useState(true)
  const [selected, setSelected] = useState<string | null>(null)
  const [viewport, setViewport] = useState(initial)
  const [mapWidth, setMapWidth] = useState(780)
  const [mapHeight, setMapHeight] = useState(480)
  const drag = useRef<{ x: number; y: number; lat: number; lon: number; pointerId: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  const touchPointers = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ distance: number; zoom: number } | null>(null)
  const [mapStyle, setMapStyle] = useState<'street'|'topographic'>('street')
  const [locationMessage, setLocationMessage] = useState('')
  const [locating, setLocating] = useState(false)
  const [copyMessage, setCopyMessage] = useState('')
  useEffect(() => {
    const el = document.getElementById('atlas-map')
    if (!el) return
    const observer = new ResizeObserver(() => { setMapWidth(el.clientWidth); setMapHeight(el.clientHeight) })
    observer.observe(el); return () => observer.disconnect()
  }, [])
  const refresh = async () => {
    const sequence = ++refreshSequence.current
    setBusy(true); setError('')
    try {
      const result = await getCameraAtlas(traffic, alpr)
      if (sequence !== refreshSequence.current) return
      setData(result); setSelected(null)
    } catch (cause) {
      if (sequence === refreshSequence.current) setError(cause instanceof Error ? cause.message : 'Camera source lookup unavailable')
    } finally {
      if (sequence === refreshSequence.current) setBusy(false)
    }
  }
  useEffect(() => { void refresh(); return () => { refreshSequence.current += 1 } }, [traffic, alpr])
  const shown = useMemo(() => data?.locations.filter(p => (p.type === 'traffic' && traffic) || (p.type === 'alpr' && alpr)) ?? [], [data, traffic, alpr])
  const activePoint = shown.find(p => p.id === selected)
  useEffect(() => {
    let active = true
    let ownedUrl: string | null = null
    setStillUrl(null)
    setStillError('')
    const p = activePoint
    if (p?.snapshot_district && p.snapshot_icd_id) {
      setStillBusy(true)
      fetchOfficialCameraSnapshot(p.snapshot_district, p.snapshot_icd_id)
        .then(blob => {
          if (!active) return
          ownedUrl = URL.createObjectURL(blob)
          setStillUrl(ownedUrl)
        })
        .catch(e => { if (active) setStillError(e instanceof Error ? e.message : 'Snapshot unavailable') })
        .finally(() => { if (active) setStillBusy(false) })
    } else setStillBusy(false)
    return () => { active = false; if (ownedUrl) URL.revokeObjectURL(ownedUrl) }
  }, [activePoint?.id])
  const [cx,cy] = mercator(viewport.lat, viewport.lon, viewport.zoom)
  const startX = Math.floor((cx - mapWidth/2) / TILE) - 2
  const startY = Math.floor((cy - mapHeight/2) / TILE) - 2
  const cols = Math.ceil(mapWidth/TILE)+6
  const rows = Math.ceil(mapHeight/TILE)+6
  const tiles: Array<{x:number;y:number;left:number;top:number}> = []
  const maxTile = 2 ** viewport.zoom
  for(let ix=0; ix<cols;ix++) for(let iy=0;iy<rows;iy++){
    const x=startX+ix,y=startY+iy
    if(y>=0 && y<maxTile) tiles.push({x:((x%maxTile)+maxTile)%maxTile,y,left:x*TILE-cx+mapWidth/2,top:y*TILE-cy+mapHeight/2})
  }
  const pan=(dx:number,dy:number)=>{
    const [x,y]=mercator(viewport.lat,viewport.lon,viewport.zoom)
    const nx=x+dx,ny=y+dy,scale=TILE*2**viewport.zoom
    const lon=nx/scale*360-180
    const n=Math.PI-2*Math.PI*ny/scale
    const lat=180/Math.PI*Math.atan(Math.sinh(n))
    setViewport(old=>({...old,lat:clamp(lat,32.28,33.40),lon:clamp(lon,-98.32,-96.20)}))
  }
  const changeZoom = (delta: number) => setViewport(s => ({ ...s, zoom: clamp(s.zoom + delta, 7, 13) }))
  const handleWheel = (event: WheelEvent<HTMLDivElement>) => {
    event.preventDefault()
    if (event.deltaY) changeZoom(event.deltaY < 0 ? 1 : -1)
  }
  const separation = () => {
    const values = [...touchPointers.current.values()]
    if (values.length < 2) return 0
    return Math.hypot(values[0].x - values[1].x, values[0].y - values[1].y)
  }
  const beginDrag = (event: PointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button,a,select')) return
    if (event.pointerType === 'touch') {
      touchPointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
      event.currentTarget.setPointerCapture(event.pointerId)
      if (touchPointers.current.size === 2) {
        drag.current = null
        pinch.current = { distance: separation(), zoom: viewport.zoom }
        setDragging(false)
        return
      }
      if (touchPointers.current.size > 2) return
    } else if (event.button !== 0) return
    if (pinch.current) return
    drag.current = { x: event.clientX, y: event.clientY, lat: viewport.lat, lon: viewport.lon, pointerId: event.pointerId }
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.setPointerCapture(event.pointerId)
    setDragging(true)
  }
  const moveDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'touch' && touchPointers.current.has(event.pointerId)) {
      touchPointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
      if (pinch.current && touchPointers.current.size >= 2) {
        const nextDistance = separation()
        if (pinch.current.distance > 1 && nextDistance > 1) {
          const nextZoom = clamp(Math.round(pinch.current.zoom + Math.log2(nextDistance / pinch.current.distance) * 1.5), 7, 13)
          setViewport(v => nextZoom === v.zoom ? v : { ...v, zoom: nextZoom })
        }
        return
      }
    }
    const start = drag.current
    if (!start || event.pointerId !== start.pointerId) return
    const [x, y] = mercator(start.lat, start.lon, viewport.zoom)
    const scale = TILE * 2 ** viewport.zoom
    const nx = x - (event.clientX - start.x), ny = y - (event.clientY - start.y)
    const n = Math.PI - 2 * Math.PI * ny / scale
    setViewport(v => ({ ...v, lon: clamp(nx / scale * 360 - 180, -98.32, -96.20), lat: clamp(180 / Math.PI * Math.atan(Math.sinh(n)), 32.28, 33.40) }))
  }
  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'touch') {
      touchPointers.current.delete(event.pointerId)
      if (pinch.current) {
        pinch.current = null
        // A remaining touch starts a fresh one-finger pan without jumping.
        const remaining = [...touchPointers.current.entries()][0]
        if (remaining) {
          const [id, point] = remaining
          drag.current = { x: point.x, y: point.y, lat: viewport.lat, lon: viewport.lon, pointerId: id }
          setDragging(true)
        }
      }
    }
    if (drag.current?.pointerId === event.pointerId) {
      drag.current = null
      setDragging(false)
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  }
  const locateMe = () => {
    if (!navigator.geolocation) { setLocationMessage('Device geolocation is not supported.'); return }
    setLocating(true); setLocationMessage('')
    navigator.geolocation.getCurrentPosition(position => {
      setLocating(false)
      const { latitude: lat, longitude: lon } = position.coords
      if (lat < 32.28 || lat > 33.40 || lon < -98.32 || lon > -96.20) {
        setLocationMessage('Your location is outside the North Texas camera pilot. No location was saved or sent to SpecterLoom.')
        return
      }
      setViewport(v => ({ ...v, lat, lon, zoom: Math.max(v.zoom, 11) }))
      setLocationMessage('Map centered on your device location. Location is not saved or sent to SpecterLoom.')
    }, () => { setLocating(false); setLocationMessage('Location unavailable or permission denied. Map remains usable.') }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 })
  }
  const copyCameraDetails = async () => {
    if (!activePoint) return
    const record = [activePoint.name, activePoint.type.toUpperCase(), activePoint.lat.toFixed(5) + ', ' + activePoint.lon.toFixed(5), 'Source: ' + activePoint.source, 'Retrieved: ' + activePoint.retrieved_at, activePoint.source_url].join('\\n')
    try { await navigator.clipboard.writeText(record); setCopyMessage('Source-linked record copied.') }
    catch { setCopyMessage('Clipboard access unavailable. Use the original source link.') }
  }
  const statuses = data?.sources ?? []
  return <main className="camera-atlas">
    <header className="camera-atlas-header"><div><small>PUBLIC INFRASTRUCTURE / NORTH TEXAS PILOT</small><h1>Camera Atlas</h1><p>Official traffic-camera locations alongside community-reported ALPR infrastructure. Map pins do not imply a playable feed or verified manufacturer.</p></div><button onClick={()=>void refresh()} disabled={busy}><RefreshCw size={14}/>{busy?'FETCHING…':'REFRESH SOURCES'}</button></header>
    <div className="camera-atlas-filters">
      <label><input type="checkbox" checked={traffic} onChange={e=>setTraffic(e.target.checked)}/> <Camera size={14}/> TxDOT traffic locations</label>
      <label><input type="checkbox" checked={alpr} onChange={e=>setAlpr(e.target.checked)}/> <ShieldCheck size={14}/> OpenStreetMap ALPR documentation</label>
      <a className="camera-atlas-weather-link" href="https://weathercams.faa.gov/" target="_blank" rel="noopener noreferrer"><CloudSun size={14}/> OPEN FAA WEATHER MAP (EXTERNAL) <ExternalLink size={12}/></a>
    </div>
    <div className="camera-atlas-body">
      <section className="camera-atlas-map-frame" aria-label="Interactive location map">
        <div id="atlas-map" className={"camera-atlas-map"+(dragging?" is-dragging":"")} role="group" aria-label="Map of North Texas with public-source camera markers" onWheel={handleWheel} onPointerDown={beginDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}>
          {tiles.map(t=><img key={mapStyle+'-'+viewport.zoom+'-'+t.x+'-'+t.y} draggable={false} loading="lazy" alt="" className="camera-atlas-tile" style={{left:t.left,top:t.top}} src={mapStyle === "street" ? `https://tile.openstreetmap.org/${viewport.zoom}/${t.x}/${t.y}.png` : `https://tile.opentopomap.org/${viewport.zoom}/${t.x}/${t.y}.png`}/>)}
          {shown.map(p=>{const [x,y]=mercator(p.lat,p.lon,viewport.zoom);const left=x-cx+mapWidth/2,top=y-cy+mapHeight/2;if(left < -20 || left>mapWidth+20 || top < -20 || top>mapHeight+20)return null;return <button key={p.id} type="button" className={'camera-atlas-pin '+p.type+(p.id===selected?' selected':'')} style={{left,top}} title={p.name} aria-label={p.type==='alpr'?'Community ALPR record: '+p.name:'TxDOT camera: '+p.name} onClick={()=>{setSelected(p.id);setCopyMessage("")}}>{p.type==='traffic'?'T':'A'}</button>})}
          <div className="camera-atlas-map-style"><label htmlFor="camera-basemap">BASEMAP</label><select id="camera-basemap" value={mapStyle} onChange={e=>setMapStyle(e.target.value as "street"|"topographic")}><option value="street">Street</option><option value="topographic">Topographic</option></select><button type="button" onClick={()=>setViewport(initial)}>RESET VIEW</button><button type="button" onClick={locateMe} disabled={locating} aria-label="Center map on my location"><LocateFixed size={13}/> {locating ? "LOCATING…" : "LOCATE ME"}</button></div><div className="camera-atlas-zoom"><button aria-label="Zoom in" onClick={()=>setViewport(s=>({...s,zoom:clamp(s.zoom+1,7,13)}))}>+</button><button aria-label="Zoom out" onClick={()=>setViewport(s=>({...s,zoom:clamp(s.zoom-1,7,13)}))}>−</button><button aria-label="Pan north" onClick={()=>pan(0,-150)}>↑</button><button aria-label="Pan west" onClick={()=>pan(-150,0)}>←</button><button aria-label="Pan east" onClick={()=>pan(150,0)}>→</button><button aria-label="Pan south" onClick={()=>pan(0,150)}>↓</button></div>
          <div className="camera-atlas-attribution">© OpenStreetMap contributors · Topographic tiles © OpenTopoMap contributors · source records separately attributed</div>
        </div>
      </section>
      <aside className="camera-atlas-inspector">
        <div className="camera-atlas-panel"><small>CAMERA LOCATION RECORDS</small><h2>{shown.length} mapped points</h2><p>Drag or swipe to pan; pinch on touchscreens or scroll the wheel to zoom. Pins open details. The pilot covers the Dallas–Fort Worth area only.</p>{locationMessage && <p role="status">{locationMessage}</p>}<p>{data?.coverage ?? 'Awaiting provider responses.'}</p><div className="camera-atlas-source-state">{statuses.map(s=><div key={s.type}><span>{s.type.toUpperCase()}</span><strong>{s.status.replaceAll('_', ' ')} · {s.count}</strong></div>)}</div>{data && <p>Locations retrieved: {new Date(data.retrieved_at).toLocaleString()}</p>}{error&&<p role="alert" className="camera-atlas-error">{error}{data ? ". Previously loaded locations remain visible; this refresh did not verify their current status." : ""}</p>}</div>
        {activePoint?<div className="camera-atlas-panel"><small>{activePoint.type==='alpr'?'COMMUNITY ALPR RECORD':'TXDOT PUBLIC CAMERA RECORD'}</small><h2>{activePoint.name}</h2><p><MapPin size={14}/> {activePoint.lat.toFixed(5)}, {activePoint.lon.toFixed(5)}</p>{activePoint.type === 'traffic' && <div className="camera-atlas-snapshot"><strong>OFFICIAL CAMERA STILL</strong>{stillBusy ? <p>Loading fresh TxDOT image…</p> : stillUrl ? <><img src={stillUrl} alt={'TxDOT public camera still for '+activePoint.name}/><small>Still image retrieved on selection. Not a live video stream.</small></> : <p>{stillError || 'No directly accessible camera image linked to this location. Open the official TxDOT viewer below.'}</p>}</div>}<button type="button" className="camera-atlas-copy" onClick={()=>void copyCameraDetails()}><Copy size={13}/> COPY CAMERA RECORD</button>{copyMessage && <p role="status">{copyMessage}</p>}<p><strong>Source:</strong> {activePoint.source}</p><p><strong>Evidence:</strong> {activePoint.confidence.replaceAll('_',' ')}</p><p><strong>Manufacturer:</strong> {activePoint.manufacturer || 'Unknown / not established'}</p><p><strong>Access:</strong> {activePoint.access.replaceAll('_',' ')}</p><p><strong>Retrieved:</strong> {new Date(activePoint.retrieved_at).toLocaleString()}</p><a href={activePoint.source_url} target="_blank" rel="noreferrer">VIEW ORIGINAL SOURCE <ExternalLink size={13}/></a>{activePoint.viewer_url&&<a href={activePoint.viewer_url} target="_blank" rel="noreferrer">OPEN PUBLIC VIEWER <ExternalLink size={13}/></a>}</div>:<div className="camera-atlas-panel"><small>SELECT A MAP PIN</small><p>Choose a traffic or ALPR location to inspect its source, coordinates, access rights and provenance. Public ALPR records are not footage, plate data or government-confirmed inventory.</p></div>}
        <div className="camera-atlas-panel"><small>OFFICIAL AND DOCUMENTATION LINKS</small>{catalog.map(c=><a key={c.id} href={c.url} target="_blank" rel="noreferrer"><span>{c.title}<small>{c.label}</small></span><ExternalLink size={13}/></a>)}</div>
      </aside>
    </div>
    <footer className="camera-atlas-footer">Location data is source-reported and incomplete. No inference about camera operational status, manufacturer or monitored vehicles. Weather source is catalog-only until its geolocated API is verified.</footer>
  </main>
}
