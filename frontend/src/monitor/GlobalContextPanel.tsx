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
    <form className="country-query" onSubmit={event => { event.preventDefault(); void load() }}>
      <label className="country-query-input">COUNTRY CODE
        <input value={countryCode} maxLength={3} onChange={event => setCountryCode(event.target.value.toUpperCase().replace(/[^A-Z]/g, ''))} aria-label="Country code" placeholder="e.g. US" autoComplete="off" spellCheck={false} />
      </label>
      <button className="country-query-button" type="submit" disabled={loading || countryCode.length < 2} aria-busy={loading}>{loading ? 'LOADING COUNTRY DATA…' : 'LOAD COUNTRY DATA →'}</button>
      <span className="country-query-help">Enter a 2- or 3-letter code. World Bank statistical data, not live event intelligence.</span>
    </form>
    <div className="country-presets" aria-label="Quick country selection"><span>QUICK SELECT</span>
      {([['US', 'United States'], ['UA', 'Ukraine'], ['JP', 'Japan'], ['DE', 'Germany'], ['BR', 'Brazil']] as const).map(([code, label]) => (
        <button type="button" key={code} aria-pressed={countryCode === code} onClick={() => { setCountryCode(code); setError(null) }}>{label}</button>
      ))}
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
