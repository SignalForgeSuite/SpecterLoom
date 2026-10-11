import { useEffect, useState, type FormEvent } from 'react'
import { getRelatedNews, type NewsCoverage } from '../api'

export function NewsCoveragePanel({ initialLocation = '', initialTopic = 'weather' }: { initialLocation?: string; initialTopic?: string }) {
  const [place, setPlace] = useState(initialLocation)
  const [topic, setTopic] = useState(initialTopic)
  const [coverage, setCoverage] = useState<NewsCoverage | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { setPlace(initialLocation); setCoverage(null); setError(null) }, [initialLocation])
  const search = async (event: FormEvent) => {
    event.preventDefault()
    if (busy || place.trim().length < 3 || topic.trim().length < 3) return
    setBusy(true); setError(null); setCoverage(null)
    try { setCoverage(await getRelatedNews(place.trim(), topic.trim())) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'News unavailable') }
    finally { setBusy(false) }
  }
  return <section className="news-coverage" aria-label="Related news coverage">
    <div className="news-coverage-heading"><div><small>OPEN-SOURCE NEWS DISCOVERY</small><h3>Related news coverage</h3><p>Search for current published reporting. These results do not independently confirm the incident.</p></div><span>GDELT / LAST 7 DAYS</span></div>
    <form className="news-search-form" onSubmit={event => void search(event)}>
      <label>LOCATION<input aria-label="News location" value={place} onChange={event => setPlace(event.target.value)} maxLength={120} placeholder="Florida" required minLength={3}/></label>
      <label>TOPIC<input aria-label="News topic" value={topic} onChange={event => setTopic(event.target.value)} maxLength={80} placeholder="severe weather" required minLength={3}/></label>
      <button type="submit" disabled={busy || place.trim().length < 3 || topic.trim().length < 3}>{busy ? 'CHECKING SOURCES…' : 'FIND COVERAGE ↗'}</button>
    </form>
    {error && <p role="alert" className="news-coverage-error">{error}</p>}
    {coverage && <div role="status" className="news-coverage-results">
      <p className="news-coverage-note">{coverage.truth_semantics} · CHECKED {new Date(coverage.retrieved_at).toLocaleString()} · {coverage.articles.length} STORIES FOUND</p>
      {coverage.articles.length === 0 ? <p>No matching stories found in the last 7 days. This is not proof that an event did not occur.</p> : <ul>{coverage.articles.map((article,i) => <li key={article.url}><a href={article.url} target="_blank" rel="noopener noreferrer"><b>{article.title}</b><span>OPEN PUBLISHER ↗</span></a><small>{article.publisher} · {article.discovered_at ? new Date(article.discovered_at).toLocaleString() : 'DISCOVERY TIME UNKNOWN'} · {article.language}</small></li>)}</ul>}
      <p className="news-coverage-note">Source discovery: {coverage.provider}. News discovery times are not event timestamps; confirm operational warnings with official agencies.</p>
    </div>}
  </section>
}
