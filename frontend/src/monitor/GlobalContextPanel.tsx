import { useState } from 'react'
import { CountryInsights } from './CountryInsights'
import { getCountryContext, type CountryContext, type GlobalContextMetric } from '../api'

const LABELS: Record<string, string> = {
  population: 'Population',
  gdp_usd: 'GDP',
  gdp_per_capita_usd: 'GDP per capita',
  gdp_growth_percent: 'GDP growth',
  urban_population_percent: 'Urban population',
  internet_users_percent: 'Internet users',
  life_expectancy_years: 'Life expectancy',
  unemployment_percent: 'Unemployment',
}

function formatMetric(metric: GlobalContextMetric) {
  if (metric.value === null) return 'UNKNOWN'
  if (metric.unit === 'people') return Math.round(metric.value).toLocaleString()
  if (metric.unit === 'current USD') return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 }).format(metric.value)
  if (metric.unit === 'percent') return `${metric.value.toFixed(1)}%`
  if (metric.unit === 'years') return `${metric.value.toFixed(1)} years`
  return metric.value.toLocaleString()
}

export function GlobalContextPanel() {
  const [countryCode, setCountryCode] = useState('US')
  const [context, setContext] = useState<CountryContext | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = async () => {
    setLoading(true); setError(null)
    try { setContext(await getCountryContext(countryCode)) }
    catch (err) { setContext(null); setError(err instanceof Error ? err.message : 'Global context unavailable') }
    finally { setLoading(false) }
  }

  return <section className="monitor-panel" aria-labelledby="global-context-title" style={{ marginTop: 12, padding: 16 }}>
    <div className="monitor-panel-title">
      <span>GLOBAL CONTEXT</span>
      <h2 id="global-context-title">Country Intelligence</h2>
    </div>
    <div className="country-command" aria-label="Country intelligence lookup">
      <div className="country-command-intro">
        <div className="country-command-emblem" aria-hidden="true">◎</div>
        <div>
          <span className="country-command-eyebrow">COUNTRY INTELLIGENCE / DISCOVERY</span>
          <h3>Where should we investigate?</h3>
          <p>Select a country to unlock its economic indicators, historical trends, and intelligence brief.</p>
        </div>
      </div>
      <form className="country-query country-command-form" onSubmit={event => { event.preventDefault(); void load() }}>
        <label className="country-query-input">COUNTRY / ISO CODE
          <input value={countryCode} maxLength={3} onChange={event => setCountryCode(event.target.value.toUpperCase().replace(/[^A-Z]/g, ''))} aria-label="Country code" placeholder="US" autoComplete="off" spellCheck={false} />
        </label>
        <button className="country-query-button country-command-launch" type="submit" disabled={loading || countryCode.length < 2} aria-busy={loading}>
          <span aria-hidden="true">{loading ? '◌' : '↗'}</span>
          <span>{loading ? 'RETRIEVING INTELLIGENCE…' : 'EXPLORE COUNTRY'}</span>
        </button>
      </form>
      <div className="country-presets" aria-label="Suggested countries">
        <span>SUGGESTED DESTINATIONS</span>
        {([['US', 'United States'], ['UA', 'Ukraine'], ['JP', 'Japan'], ['DE', 'Germany'], ['BR', 'Brazil']] as const).map(([code, label]) => (
          <button type="button" key={code} aria-pressed={countryCode === code} onClick={() => { setCountryCode(code); setError(null) }}><strong>{label}</strong><small>{code}</small></button>
        ))}
      </div>
      <div className="country-command-footer"><span>WORLD BANK OPEN DATA</span><span>HISTORICAL STATISTICS · NOT LIVE EVENTS</span></div>
    </div>
    {error && <p className="feed-error country-error" role="alert"><strong>COUNTRY DATA UNAVAILABLE</strong><span>{error} You can retry or select another country.</span></p>}
    {context && <div style={{ marginTop: 14 }}>
      <div className="truth-chips"><b>{context.truth_semantics}</b><b>{context.freshness.replaceAll('_', ' ')}</b></div>
      <h3 style={{ margin: '10px 0 6px' }}>{context.country_name} · {context.country_code}</h3>
      <dl className="inspector-facts">
        {Object.entries(context.metrics).map(([key, metric]) => <div key={key}><dt>{LABELS[key] ?? key.replaceAll('_', ' ').toUpperCase()}</dt><dd>{formatMetric(metric)} · {metric.observation_year ?? 'YEAR UNKNOWN'} · {metric.freshness.replaceAll('_', ' ')}</dd></div>)}
        <div><dt>SOURCE</dt><dd>{context.source}</dd></div>
        <div><dt>RETRIEVED</dt><dd>{new Date(context.retrieved_at).toLocaleString()}</dd></div>
        <div><dt>METHOD</dt><dd>{context.provenance.method}</dd></div>
      </dl>
      <a className="source-reference" href={context.source_url} target="_blank" rel="noopener noreferrer">OPEN WORLD BANK SOURCE ↗</a>
      <CountryInsights context={context} />
    </div>}
  </section>
}
