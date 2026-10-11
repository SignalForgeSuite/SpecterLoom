import { useEffect, useState, type FormEvent } from 'react'
import { ExternalLink, Play, RadioTower, Search, ShieldCheck, Tv } from 'lucide-react'
import { getBroadcastChannels, resolveBroadcast, discoverChannelLive, currentUser, getSharedBroadcastPresets, publishSharedBroadcastPreset, deleteSharedBroadcastPreset, type BroadcastChannel, type ResolvedBroadcast } from '../api'

const fallbackChannels: BroadcastChannel[] = [
  { id:'dw', name:'DW News',region:'Europe / Global',language:'English',channel_url:'https://www.youtube.com/@dwnews',live_page_url:'https://www.youtube.com/@dwnews/live',broadcast_state:'NOT_CHECKED' },
  { id:'france24', name:'France 24 English',region:'Europe / Global',language:'English',channel_url:'https://www.youtube.com/@FRANCE24English',live_page_url:'https://www.youtube.com/@FRANCE24English/live',broadcast_state:'NOT_CHECKED' },
  { id:'sky', name:'Sky News',region:'UK / Global',language:'English',channel_url:'https://www.youtube.com/@SkyNews',live_page_url:'https://www.youtube.com/@SkyNews/live',broadcast_state:'NOT_CHECKED' },
  { id:'aljazeera', name:'Al Jazeera English',region:'Middle East / Global',language:'English',channel_url:'https://www.youtube.com/@aljazeeraenglish',live_page_url:'https://www.youtube.com/@aljazeeraenglish/live',broadcast_state:'NOT_CHECKED' },
  { id:'euronews', name:'Euronews',region:'Europe',language:'Multilingual',channel_url:'https://www.youtube.com/@euronews',live_page_url:'https://www.youtube.com/@euronews/live',broadcast_state:'NOT_CHECKED' },
  { id:'reuters', name:'Reuters',region:'Global',language:'English',channel_url:'https://www.youtube.com/@Reuters',live_page_url:'https://www.youtube.com/@Reuters/live',broadcast_state:'NOT_CHECKED' },
  { id:'nasa', name:'NASA Live',region:'Space / Global',language:'English',channel_url:'https://www.youtube.com/@NASA',live_page_url:'https://www.youtube.com/@NASA/live',broadcast_state:'NOT_CHECKED' },
  { id:'bbc', name:'BBC News',region:'UK / Global',language:'English',channel_url:'https://www.youtube.com/@BBCNews',live_page_url:'https://www.youtube.com/@BBCNews/live',broadcast_state:'NOT_CHECKED' },
  { id:'arte', name:'ARTE.tv Documentary',region:'Europe / Global',language:'Multilingual',channel_url:'https://www.youtube.com/@artetvdocumentary',live_page_url:'https://www.youtube.com/@artetvdocumentary/live',broadcast_state:'NOT_CHECKED' },
  { id:'fox5ny', name:'Fox 5 New York CCTV',region:'New York / USA',language:'English',channel_url:'https://www.youtube.com/@fox5newyork',live_page_url:'https://www.youtube.com/@fox5newyork/live',broadcast_state:'NOT_CHECKED' },
  { id:'un', name:'United Nations',region:'Global',language:'Multilingual',channel_url:'https://www.youtube.com/@unitednations',live_page_url:'https://www.youtube.com/@unitednations/live',broadcast_state:'NOT_CHECKED' },
  { id:'surfline', name:'Surfline',region:'Coastal / Global',language:'English',channel_url:'https://www.youtube.com/@surfline',live_page_url:'https://www.youtube.com/@surfline/live',broadcast_state:'NOT_CHECKED' },
  { id:'streamtime', name:'StreamTime Live',region:'Global',language:'English',channel_url:'https://www.youtube.com/@streamtimelive',live_page_url:'https://www.youtube.com/@streamtimelive/live',broadcast_state:'NOT_CHECKED' },
]
const STORAGE_KEY = 'specterloom.newsroom.favorites.v1'
const PRESETS_KEY = 'specterloom.newsroom.presets.v1'
const SKY_TEST_URL = 'https://www.youtube.com/watch?v=xDWQ3LkccY8'
function readPresets(): Record<string, string> {
  try {
    const saved = JSON.parse(localStorage.getItem(PRESETS_KEY) || '{}')
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? Object.fromEntries(Object.entries(saved).filter(([id, url]) => /^[a-z0-9]+$/.test(id) && typeof url === 'string')) as Record<string,string> : {}
  } catch { return {} }
}
function readFavorites(): string[] {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')
    return Array.isArray(data) ? data.filter((x): x is string => typeof x === 'string') : []
  } catch { return [] }
}
export function GlobalNewsroom() {
  const [channels, setChannels] = useState<BroadcastChannel[]>(fallbackChannels)
  const [directoryError, setDirectoryError] = useState('')
  const [favorites, setFavorites] = useState<string[]>(readFavorites)
  const [onlyFavorites, setOnlyFavorites] = useState(false)
  const [presets, setPresets] = useState<Record<string,string>>(readPresets)
  const [sharedPresets, setSharedPresets] = useState<Record<string,string>>({})
  const [isAdmin, setIsAdmin] = useState(false)
  const [sharedState, setSharedState] = useState('LOADING')
  const [publishing, setPublishing] = useState(false)
  const [presetBackup, setPresetBackup] = useState('')
  const [presetTarget, setPresetTarget] = useState('sky')
  const [manualOpen, setManualOpen] = useState(false)
  const [link, setLink] = useState('')
  const [broadcast, setBroadcast] = useState<ResolvedBroadcast | null>(null)
  const [playing, setPlaying] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loadingChannel, setLoadingChannel] = useState<string | null>(null)
  const [channelMessage, setChannelMessage] = useState('')
  const [error, setError] = useState('')
  const [playbackConcern, setPlaybackConcern] = useState(false)
  useEffect(() => {
    let active = true
    getBroadcastChannels().then(data => { if (active) setChannels(data.channels) })
      .catch(() => { if (active) setDirectoryError('Using the local broadcaster directory; server discovery unavailable.') })
    return () => { active = false }
  }, [])
  useEffect(() => {
    let active = true
    currentUser().then(user => { if (active) setIsAdmin(user.role === 'ADMIN') }).catch(() => undefined)
    getSharedBroadcastPresets()
      .then(data => {
        if (!active) return
        setSharedPresets(Object.fromEntries(data.presets.map(p => [p.channel_id, p.watch_url])))
        setSharedState('CONNECTED')
      })
      .catch(() => { if (active) setSharedState('UNAVAILABLE') })
    return () => { active = false }
  }, [])
  const importPresetBackup = () => {
    try {
      const value = JSON.parse(presetBackup)
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('A JSON object of channel IDs and video URLs is required.')
      const allowed = Object.fromEntries(Object.entries(value).filter(([id, url]) =>
        channels.some(channel => channel.id === id) && typeof url === 'string' &&
        /^https:\/\/(www\.)?(youtube\.com\/(watch\?v=|live\/)|youtu\.be\/)/.test(url)
      )) as Record<string,string>
      if (!Object.keys(allowed).length) throw Error('No valid YouTube source URLs matched existing broadcaster IDs.')
      const next = { ...presets, ...allowed }
      setPresets(next)
      localStorage.setItem(PRESETS_KEY, JSON.stringify(next))
      setChannelMessage(Object.keys(allowed).length + ' browser sources imported. Now choose PUBLISH MY SAVED CHANNELS TO APP.')
      setPresetBackup('')
      setError('')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not import saved source backup.') }
  }
  const publishAllSaved = async () => {
    if (!isAdmin || publishing || sharedState !== 'CONNECTED') return
    setPublishing(true)
    setError('')
    let count = 0
    try {
      const merged = { ...sharedPresets }
      for (const [id, url] of Object.entries(presets)) {
        if (!channels.some(ch => ch.id === id)) continue
        const response = await publishSharedBroadcastPreset(id, url)
        merged[id] = response.preset.watch_url
        count++
      }
      setSharedPresets(merged)
      setChannelMessage(count ? count + ' saved sources published to the shared SpecterLoom database.' : 'No local sources were waiting to be published.')
    } catch (reason) {
      setError((reason instanceof Error ? reason.message : 'Could not publish') + '. ' + count + ' channels published before the interruption.')
      const refreshed = await getSharedBroadcastPresets().catch(() => null)
      if (refreshed) setSharedPresets(Object.fromEntries(refreshed.presets.map(p => [p.channel_id, p.watch_url])))
    } finally { setPublishing(false) }
  }
  const publishCurrentPreset = async (channelId: string, url: string) => {
    if (!isAdmin || sharedState !== 'CONNECTED') return
    setPublishing(true); setError('')
    try {
      const result = await publishSharedBroadcastPreset(channelId, url)
      setSharedPresets(previous => ({ ...previous, [channelId]: result.preset.watch_url }))
      setChannelMessage('Channel published to the shared SpecterLoom database. All users can now load it.')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Database save failed') }
    finally { setPublishing(false) }
  }
  const unpublishChannel = async (id: string) => {
    if (!isAdmin) return
    setPublishing(true); setError('')
    try {
      await deleteSharedBroadcastPreset(id)
      setSharedPresets(old => { const next = { ...old }; delete next[id]; return next })
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Database removal failed') }
    finally { setPublishing(false) }
  }

  const toggleFavorite = (id: string) => {
    setFavorites(previous => {
      const next = previous.includes(id) ? previous.filter(x => x !== id) : [...previous,id]
      try { localStorage.setItem(STORAGE_KEY,JSON.stringify(next)) } catch { /* optional personalization */ }
      return next
    })
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError(''); setBroadcast(null); setPlaying(false); setPlaybackConcern(false)
    try { const video = await resolveBroadcast(link.trim()); setBroadcast(video); setPlaying(true) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to verify this YouTube video.') }
    finally { setBusy(false) }
  }
  const savePreset = () => {
    if (!link.trim() || !/^https:\/\//.test(link.trim())) { setError('Paste a YouTube watch URL before saving a channel preset.'); return }
    const next = { ...presets, [presetTarget]: link.trim() }
    setPresets(next)
    try { localStorage.setItem(PRESETS_KEY, JSON.stringify(next)) } catch { setError('Browser storage is unavailable. This preset cannot be retained.') }
    setChannelMessage('Preset saved in this browser. Select its channel to verify and play it.')
  }
  const clearPreset = (id: string) => {
    const next = { ...presets }
    delete next[id]
    setPresets(next)
    try { localStorage.setItem(PRESETS_KEY, JSON.stringify(next)) } catch { /* optional */ }
  }
  const tuneLive = async (channel: BroadcastChannel) => {
    if (busy || loadingChannel) return
    setLoadingChannel(channel.id)
    setChannelMessage('')
    setError('')
    setPlaybackConcern(false)
    setPlaying(false)
    setBroadcast(null)
    try {
      const saved = sharedPresets[channel.id] || presets[channel.id] || (channel.id === 'sky' ? SKY_TEST_URL : '')
      if (saved) {
        const checked = await resolveBroadcast(saved)
        if (checked.embeddable) {
          setBroadcast(checked); setLink(checked.watch_url); setPlaying(true)
          setChannelMessage(channel.name + (checked.live_state === 'LIVE_CONFIRMED'
            ? ': source confirmed LIVE by YouTube. Playback opened in SpecterLoom.'
            : ': video is embeddable, but LIVE status is not confirmed. Playing as a video source.'))
          return
        }
        setChannelMessage(channel.name + ': source cannot be embedded. Trying live discovery.')
      }
      const result = await discoverChannelLive(channel.id)
      if (result.broadcast && result.status === 'LIVE_CONFIRMED') {
        setBroadcast(result.broadcast)
        setPlaying(true)
        setLink(result.broadcast.watch_url)
        setChannelMessage(`${channel.name}: confirmed live at ${new Date(result.checked_at).toLocaleTimeString()}. Playing in SpecterLoom.`)
      } else {
        setChannelMessage(`${channel.name}: ${result.status === 'NO_LIVE_FOUND' ? 'no currently discoverable live broadcast' : result.status === 'NO_EMBEDDABLE_LIVE' ? 'live coverage could not be confirmed as embeddable' : 'channel not found'}. Use FIND FEED to check directly with the broadcaster.`)
      }
    } catch (reason) {
      setChannelMessage(`${channel.name}: ${reason instanceof Error ? reason.message : 'Live discovery unavailable'}`)
    } finally { setLoadingChannel(null) }
  }
  const broadcaster = broadcast ? channels.find(ch => {
    const publisher = broadcast.publisher.toLowerCase().replace(/[^a-z0-9]/g, '')
    const name = ch.name.toLowerCase().replace(/[^a-z0-9]/g, '')
    return publisher === name || publisher.includes(name) || name.includes(publisher)
  }) : null
  return <main className="newsroom-workspace">
    <header className="newsroom-hero">
      <div><small>GLOBAL INTELLIGENCE / MEDIA MONITORING</small><h1>Global Newsroom</h1>
        <p>Connect to broadcaster channels and inspect operator-selected YouTube streams. Publisher content is not verified event intelligence.</p></div>
      <span className="newsroom-standby"><RadioTower size={16}/> BROADCAST MONITOR · OPERATOR CONTROLLED</span>
    </header>
    <div className="newsroom-layout">
      <section className="newsroom-main" aria-label="Broadcast viewer">
        <div className="newsroom-section-heading"><div><small>01 / BROADCAST VIEWER</small><h2>Signal window</h2></div><span>{broadcast ? broadcast.live_state.replaceAll('_',' ') : 'NO STREAM SELECTED'}</span></div>
        <button type="button" className="newsroom-manual-toggle" onClick={() => setManualOpen(!manualOpen)} aria-expanded={manualOpen}>{manualOpen ? "HIDE SOURCE MANAGER ▲" : "ADD / CHANGE YOUTUBE SOURCE + "}</button>
        {manualOpen && <form className="newsroom-link-form" onSubmit={event => void submit(event)}>
          <label htmlFor="newsroom-url">YOUTUBE VIDEO OR LIVE WATCH LINK</label>
          <div><input id="newsroom-url" type="url" placeholder="https://www.youtube.com/watch?v=..." value={link} onChange={event => setLink(event.target.value)} required minLength={20}/><button type="submit" disabled={busy}>{busy ? 'CHECKING…' : 'VERIFY & LOAD →'}</button></div>
          <p>Paste a specific video link, not a channel home page. YouTube must confirm the video is embeddable. A playable video does not automatically mean a live broadcast.</p>
          {error && <p role="alert" className="newsroom-error">{error}</p>}
          <div className="newsroom-preset-controls"><label htmlFor="newsroom-preset-target">SAVE LINK AS CHANNEL PRESET</label><select id="newsroom-preset-target" value={presetTarget} onChange={e => setPresetTarget(e.target.value)}>{channels.map(ch => <option key={ch.id} value={ch.id}>{ch.name}</option>)}</select><button type="button" onClick={savePreset}>SAVE IN THIS BROWSER</button>{isAdmin && <button type="button" disabled={publishing || sharedState !== "CONNECTED"} onClick={() => void publishCurrentPreset(presetTarget, link.trim())}>PUBLISH TO APP DATABASE</button>}</div>
        </form>}
        {channelMessage && <p className="newsroom-channel-message" role="status">{channelMessage}</p>}
        <div className="newsroom-player">
          {broadcast && playing ? <iframe title={`YouTube broadcast: ${broadcast.title}`} src={broadcast.embed_url} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" /> :
            <div className="newsroom-player-idle"><Tv size={46} strokeWidth={1}/><strong>{broadcast ? broadcast.title : 'AWAITING VERIFIED VIDEO LINK'}</strong>
              <p>{broadcast ? 'Metadata was confirmed. Playback begins only when you choose to open it.' : 'Choose a broadcaster below, find a watch/live URL on YouTube, and paste that specific video URL here.'}</p>
              {broadcast && <button type="button" className="newsroom-play" onClick={() => setPlaying(true)}><Play size={16}/> START PLAYER</button>}</div>}
        </div>
        {broadcast && playbackConcern && <div className="newsroom-playback-help">
          <div><strong>VIDEO NOT PLAYING?</strong><p>YouTube sometimes retires a livestream recording or disables embedding after metadata was published. A successful metadata check does not guarantee playback. If the player says "Video unavailable", open the current broadcaster page and paste a fresh watch URL.</p></div>
          <div className="newsroom-playback-actions">
            {broadcaster && <a href={broadcaster.live_page_url} target="_blank" rel="noopener noreferrer">FIND CURRENT {broadcaster.name.toUpperCase()} FEED ↗</a>}
            <button type="button" onClick={() => { setPlaying(false); setManualOpen(true); setPlaybackConcern(false) }}>REPLACE STREAM URL</button>
          </div>
        </div>}
        {playbackConcern && <p className="newsroom-warning" role="status">Paste a fresh YouTube watch link above and select VERIFY &amp; LOAD. Playback of a retired livestream cannot be restored by refreshing the player.</p>}
        {broadcast && <div className="newsroom-meta"><div><b>{broadcast.publisher}</b><span>{broadcast.title}</span><small>METADATA CHECKED · {new Date(broadcast.metadata_checked_at).toLocaleString()}</small><small>STREAM STATUS · {broadcast.live_state.replaceAll('_',' ')}{broadcast.live_checked_at ? ' · YouTube Data API confirmed' : ' · live status not confirmed'}</small></div><a href={broadcast.watch_url} target="_blank" rel="noopener noreferrer">OPEN ON YOUTUBE <ExternalLink size={14}/></a></div>}

      </section>
      <aside className="newsroom-right" aria-label="Broadcaster directory">
        <div className="newsroom-section-heading"><div><small>02 / CURATED DIRECTORY</small><h2>Global channels</h2></div><ShieldCheck size={19}/></div>
        <p className="newsroom-directory-note">External broadcaster channel links for discovery. Availability, authenticity and live status are not continuously verified.</p>
        <p className="newsroom-directory-note">SHARED CHANNEL DATABASE · {sharedState}</p>
        {isAdmin && <details className="newsroom-import-box"><summary>IMPORT CHANNELS FROM AN OLDER PREVIEW</summary><p>One-time migration only. Paste the JSON object from your original Preview browser storage, then publish it to the shared database.</p><textarea value={presetBackup} onChange={event => setPresetBackup(event.target.value)} placeholder='{"sky":"https://www.youtube.com/watch?v=..."}' aria-label="Existing browser channel presets as JSON" rows={3}/><button type="button" onClick={importPresetBackup}>IMPORT SOURCES</button></details>}
        {isAdmin && Object.keys(presets).length > 0 && <button className="newsroom-manual-toggle" type="button" disabled={publishing || sharedState !== "CONNECTED"} onClick={() => void publishAllSaved()}>{publishing ? "PUBLISHING…" : "PUBLISH MY SAVED CHANNELS TO APP ↑"}</button>}
        {directoryError && <p className="newsroom-warning" role="status">{directoryError}</p>}
        <label className="newsroom-only-favs"><input type="checkbox" checked={onlyFavorites} onChange={e=>setOnlyFavorites(e.target.checked)}/> SHOW FAVORITES ONLY</label>
        <div className="newsroom-channels">
          {channels.filter(ch=>!onlyFavorites||favorites.includes(ch.id)).map(ch=><article className="newsroom-channel" key={ch.id}>
            <div><strong>{ch.name}</strong><small>{ch.region} · {ch.language}</small><small>{sharedPresets[ch.id] ? "SHARED SOURCE · READY FOR USERS" : presets[ch.id] ? "BROWSER SOURCE · NOT SHARED" : ch.id === "sky" ? "SKY TEST SOURCE · RECHECK ON CLICK" : "LIVE STATUS · CHECK ON DEMAND"}</small></div>
            <div><button type="button" className="newsroom-favorite" aria-label={favorites.includes(ch.id)?`Remove ${ch.name} from favorites`:`Favorite ${ch.name}`} onClick={()=>toggleFavorite(ch.id)}>{favorites.includes(ch.id)?'★':'☆'}</button>
              <button type="button" className="newsroom-watch-channel" disabled={Boolean(loadingChannel) || busy} onClick={() => void tuneLive(ch)}>{loadingChannel === ch.id ? 'SEARCHING…' : 'WATCH LIVE ▶'}</button>
              {isAdmin && sharedPresets[ch.id] && <button type="button" className="newsroom-clear-preset" disabled={publishing} onClick={() => void unpublishChannel(ch.id)}>UNPUBLISH</button>}
              {presets[ch.id] && <button type="button" className="newsroom-clear-preset" onClick={() => clearPreset(ch.id)} title="Remove saved source">CLEAR</button>}
              <a href={ch.live_page_url} target="_blank" rel="noopener noreferrer" aria-label={`Discover ${ch.name} live channel on YouTube`}>FIND FEED ↗</a></div>
          </article>)}
          {onlyFavorites && channels.every(ch=>!favorites.includes(ch.id)) && <p>No favorites saved yet. Use the star beside a channel to add one.</p>}
        </div>
      </aside>
    </div>
    <footer className="newsroom-truth"><Search size={15}/> LIVE COVERAGE means video broadcast; a stream is only confirmed live when an official provider check returns LIVE. This module never treats broadcasts as independently verified event evidence.</footer>
  </main>
}
