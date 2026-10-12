import { useEffect, useMemo, useState } from 'react'
import { Camera, CloudSun, ExternalLink, MapPin, RefreshCw, ShieldCheck } from 'lucide-react'
import { getCameraAtlas, type AtlasPoint, type AtlasResponse } from '../api'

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
  const [busy, setBusy] = useState(false)
  const [traffic, setTraffic] = useState(true)
  const [alpr, setAlpr] = useState(true)
  const [selected, setSelected] = useState<string | null>(null)
  const [viewport, setViewport] = useState(initial)
  const [mapWidth, setMapWidth] = useState(780)
  const [mapHeight, setMapHeight] = useState(480)
  useEffect(() => {
    const el = document.getElementById('atlas-map')
    if (!el) return
    const observer = new ResizeObserver(() => { setMapWidth(el.clientWidth); setMapHeight(el.clientHeight) })
    observer.observe(el); return () => observer.disconnect()
  }, [])
  const refresh = async () => {
    setBusy(true); setError('')
    try { const result = await getCameraAtlas(traffic, alpr); setData(result); setSelected(null) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Camera source lookup unavailable') }
    finally { setBusy(false) }
  }
  useEffect(() => { void refresh() }, [traffic, alpr])
  const shown = useMemo(() => data?.locations.filter(p => (p.type === 'traffic' && traffic) || (p.type === 'alpr' && alpr)) ?? [], [data, traffic, alpr])
  const activePoint = shown.find(p => p.id === selected)
  const [cx,cy] = mercator(viewport.lat, viewport.lon, viewport.zoom)
  const startX = Math.floor((cx - mapWidth/2) / TILE)
  const startY = Math.floor((cy - mapHeight/2) / TILE)
  const cols = Math.ceil(mapWidth/TILE)+2
  const rows = Math.ceil(mapHeight/TILE)+2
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
  const statuses = data?.sources ?? []
  return <main className="camera-atlas">
    <header className="camera-atlas-header"><div><small>PUBLIC INFRASTRUCTURE / NORTH TEXAS PILOT</small><h1>Camera Atlas</h1><p>Official traffic-camera locations alongside community-reported ALPR infrastructure. Map pins do not imply a playable feed or verified manufacturer.</p></div><button onClick={()=>void refresh()} disabled={busy}><RefreshCw size={14}/>{busy?'FETCHING…':'REFRESH SOURCES'}</button></header>
    <div className="camera-atlas-filters">
      <label><input type="checkbox" checked={traffic} onChange={e=>setTraffic(e.target.checked)}/> <Camera size={14}/> TxDOT traffic locations</label>
      <label><input type="checkbox" checked={alpr} onChange={e=>setAlpr(e.target.checked)}/> <ShieldCheck size={14}/> OpenStreetMap ALPR documentation</label>
      <span><CloudSun size={14}/> FAA weather cameras · catalog link</span>
    </div>
    <div className="camera-atlas-body">
      <section className="camera-atlas-map-frame" aria-label="Interactive location map">
        <div id="atlas-map" className="camera-atlas-map" role="group" aria-label="Map of North Texas with public-source camera markers">
          {tiles.map(t=><img key={t.x+'-'+t.y+'-'+t.left} draggable={false} loading="lazy" alt="" className="camera-atlas-tile" style={{left:t.left,top:t.top}} src={`https://tile.openstreetmap.org/${viewport.zoom}/${t.x}/${t.y}.png`}/>)}
          {shown.map(p=>{const [x,y]=mercator(p.lat,p.lon,viewport.zoom);const left=x-cx+mapWidth/2,top=y-cy+mapHeight/2;if(left < -20 || left>mapWidth+20 || top < -20 || top>mapHeight+20)return null;return <button key={p.id} type="button" className={'camera-atlas-pin '+p.type+(p.id===selected?' selected':'')} style={{left,top}} title={p.name} aria-label={p.type==='alpr'?'Community ALPR record: '+p.name:'TxDOT camera: '+p.name} onClick={()=>setSelected(p.id)}>{p.type==='traffic'?'T':'A'}</button>})}
          <div className="camera-atlas-zoom"><button aria-label="Zoom in" onClick={()=>setViewport(s=>({...s,zoom:clamp(s.zoom+1,7,13)}))}>+</button><button aria-label="Zoom out" onClick={()=>setViewport(s=>({...s,zoom:clamp(s.zoom-1,7,13)}))}>−</button><button aria-label="Pan north" onClick={()=>pan(0,-150)}>↑</button><button aria-label="Pan west" onClick={()=>pan(-150,0)}>←</button><button aria-label="Pan east" onClick={()=>pan(150,0)}>→</button><button aria-label="Pan south" onClick={()=>pan(0,150)}>↓</button></div>
          <div className="camera-atlas-attribution">© OpenStreetMap contributors · camera locations from named third-party sources</div>
        </div>
      </section>
      <aside className="camera-atlas-inspector">
        <div className="camera-atlas-panel"><small>CAMERA LOCATION RECORDS</small><h2>{shown.length} mapped points</h2><p>{data?.coverage ?? 'Awaiting provider responses.'}</p><div className="camera-atlas-source-state">{statuses.map(s=><div key={s.type}><span>{s.type.toUpperCase()}</span><strong>{s.status} · {s.count}</strong></div>)}</div>{error&&<p role="alert" className="camera-atlas-error">{error}</p>}</div>
        {activePoint?<div className="camera-atlas-panel"><small>{activePoint.type==='alpr'?'COMMUNITY ALPR RECORD':'TXDOT PUBLIC CAMERA RECORD'}</small><h2>{activePoint.name}</h2><p><MapPin size={14}/> {activePoint.lat.toFixed(5)}, {activePoint.lon.toFixed(5)}</p><p><strong>Source:</strong> {activePoint.source}</p><p><strong>Evidence:</strong> {activePoint.confidence.replaceAll('_',' ')}</p><p><strong>Manufacturer:</strong> {activePoint.manufacturer || 'Unknown / not established'}</p><p><strong>Access:</strong> {activePoint.access.replaceAll('_',' ')}</p><p><strong>Retrieved:</strong> {new Date(activePoint.retrieved_at).toLocaleString()}</p><a href={activePoint.source_url} target="_blank" rel="noreferrer">VIEW ORIGINAL SOURCE <ExternalLink size={13}/></a>{activePoint.viewer_url&&<a href={activePoint.viewer_url} target="_blank" rel="noreferrer">OPEN PUBLIC VIEWER <ExternalLink size={13}/></a>}</div>:<div className="camera-atlas-panel"><small>SELECT A MAP PIN</small><p>Choose a traffic or ALPR location to inspect its source, coordinates, access rights and provenance. Public ALPR records are not footage, plate data or government-confirmed inventory.</p></div>}
        <div className="camera-atlas-panel"><small>OFFICIAL AND DOCUMENTATION LINKS</small>{catalog.map(c=><a key={c.id} href={c.url} target="_blank" rel="noreferrer"><span>{c.title}<small>{c.label}</small></span><ExternalLink size={13}/></a>)}</div>
      </aside>
    </div>
    <footer className="camera-atlas-footer">Location data is source-reported and incomplete. No inference about camera operational status, manufacturer or monitored vehicles. Weather source is catalog-only until its geolocated API is verified.</footer>
  </main>
}
