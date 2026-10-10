import { useEffect, useState } from 'react'
import { getCountryContext, getCountryTrend, type CountryContext, type CountryTrend, type GlobalContextMetric } from '../api'

const METRICS = [
  ['population', 'Population'],
  ['gdp_usd', 'GDP (current USD)'],
  ['gdp_per_capita_usd', 'GDP per capita'],
  ['gdp_growth_percent', 'GDP growth'],
  ['internet_users_percent', 'Internet access'],
  ['life_expectancy_years', 'Life expectancy'],
  ['unemployment_percent', 'Unemployment'],
] as const

function format(value: number | null, unit: string) {
  if (value == null) return 'UNKNOWN'
  if (unit === 'current USD') return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 }).format(value)
  if (unit === 'people') return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value)
  if (unit === 'percent') return value.toFixed(1) + '%'
  if (unit === 'years') return value.toFixed(1) + ' years'
  return value.toLocaleString()
}

function TrendGraphic({ trend }: { trend: CountryTrend }) {
  const points = trend.points
  if (points.length < 2) return <p className="insight-muted">Insufficient historical observations to draw a trend. No values have been invented.</p>
  const values = points.map(p => p.value)
  const min = Math.min(...values), max = Math.max(...values)
  const scale = max - min || 1
  const x = (i: number) => 38 + (i / Math.max(1, points.length - 1)) * 584
  const y = (value: number) => 218 - ((value - min) / scale) * 166
  const path = points.map((point, i) => (i === 0 ? 'M' : 'L') + x(i).toFixed(1) + ',' + y(point.value).toFixed(1)).join(' ')
  return <div className="country-trend-visual">
    <svg viewBox="0 0 660 260" role="img" aria-label={`${trend.country_name} ${trend.metric_key} historical observations from ${points[0].year} to ${points[points.length - 1].year}`}>
      <line x1="38" y1="222" x2="622" y2="222" stroke="#40606b" />
      <line x1="38" y1="45" x2="38" y2="222" stroke="#40606b" />
      <path d={path} stroke="#74d1d9" strokeWidth="3.5" fill="none" strokeLinejoin="round" strokeLinecap="round" />
      {points.map((p, i) => <circle key={p.year} cx={x(i)} cy={y(p.value)} r="4" fill="#d0a463"><title>{p.year}: {format(p.value, trend.unit)}</title></circle>)}
      <text x="38" y="244" fill="#b6cbd4" fontSize="13">{points[0].year}</text>
      <text x="622" y="244" fill="#b6cbd4" fontSize="13" textAnchor="end">{points[points.length - 1].year}</text>
      <text x="46" y="36" fill="#b6cbd4" fontSize="12">{format(max, trend.unit)}</text>
      <text x="46" y="215" fill="#b6cbd4" fontSize="12">{format(min, trend.unit)}</text>
    </svg>
    <div className="country-trend-range"><span>EARLIEST · {points[0].year}: <b>{format(points[0].value, trend.unit)}</b></span><span>LATEST · {points[points.length - 1].year}: <b>{format(points[points.length - 1].value, trend.unit)}</b></span></div>
  </div>
}

function Comparison({ left, right }: { left: CountryContext; right: CountryContext }) {
  return <div className="country-compare-table" role="table" aria-label="Country statistical comparison">
    <div className="country-compare-row country-compare-heading" role="row"><b role="columnheader">INDICATOR</b><b role="columnheader">{left.country_name}</b><b role="columnheader">{right.country_name}</b></div>
    {METRICS.map(([key, label]) => {
      const a: GlobalContextMetric | undefined = left.metrics[key]
      const b: GlobalContextMetric | undefined = right.metrics[key]
      const comparable = a?.observation_year != null && a.observation_year === b?.observation_year
      return <div className="country-compare-row" role="row" key={key}><span role="cell">{label}<small>{comparable ? 'MATCHED REPORTING YEAR' : 'DIFFERENT OR MISSING YEARS · NO DIRECT RANKING'}</small></span><span role="cell">{a ? format(a.value, a.unit) : 'UNKNOWN'}<small>{a?.observation_year ?? 'YEAR UNKNOWN'}</small></span><span role="cell">{b ? format(b.value, b.unit) : 'UNKNOWN'}<small>{b?.observation_year ?? 'YEAR UNKNOWN'}</small></span></div>
    })}
  </div>
}

export function CountryInsights({ context }: { context: CountryContext }) {
  const [metric, setMetric] = useState<string>('population')
  const [trend, setTrend] = useState<CountryTrend | null>(null)
  const [trendError, setTrendError] = useState<string | null>(null)
  const [trendBusy, setTrendBusy] = useState(false)
  const [compareCode, setCompareCode] = useState('JP')
  const [comparison, setComparison] = useState<CountryContext | null>(null)
  const [compareError, setCompareError] = useState<string | null>(null)
  const [compareBusy, setCompareBusy] = useState(false)

  useEffect(() => { setTrend(null); setComparison(null); setTrendError(null); setCompareError(null) }, [context.country_code])
  useEffect(() => {
    let active = true
    setTrendBusy(true); setTrend(null); setTrendError(null)
    getCountryTrend(context.country_code, metric).then(data => { if (active) setTrend(data) }).catch(err => { if (active) setTrendError(err instanceof Error ? err.message : 'Trend unavailable') }).finally(() => { if (active) setTrendBusy(false) })
    return () => { active = false }
  }, [context.country_code, metric])

  const loadComparison = async () => {
    setCompareBusy(true); setCompareError(null); setComparison(null)
    try { setComparison(await getCountryContext(compareCode)) }
    catch (err) { setCompareError(err instanceof Error ? err.message : 'Comparison unavailable') }
    finally { setCompareBusy(false) }
  }

  const points = trend?.points ?? []
  const first = points[0], last = points[points.length - 1]
  const label = METRICS.find(([key]) => key === metric)?.[1] ?? metric
  const delta = first && last && first.year !== last.year ? last.value - first.value : null
  const pct = delta !== null && first.value !== 0 ? (delta / Math.abs(first.value)) * 100 : null
  const selectedMetric = context.metrics[metric]

  return <div className="country-insights">
    <section className="country-insight-section" aria-labelledby="trend-heading">
      <div className="country-insight-heading"><div><small>01 / HISTORICAL INTELLIGENCE</small><h3 id="trend-heading">Follow the trend</h3><p>Reported World Bank observations over time. No extrapolation or missing-year interpolation.</p></div>
        <label className="country-insight-select">INDICATOR<select value={metric} onChange={e => setMetric(e.target.value)}>{METRICS.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
      </div>
      {trendBusy && <p role="status" className="insight-muted">Loading historical observations…</p>}
      {trendError && <p role="alert" className="feed-error">Historical series unavailable: {trendError}</p>}
      {trend && <><TrendGraphic trend={trend}/><a href={trend.source_url} rel="noopener noreferrer" target="_blank" className="source-reference">VIEW INDICATOR SOURCE ↗</a></>}
    </section>
    <section className="country-insight-section" aria-labelledby="comparison-heading">
      <div className="country-insight-heading"><div><small>02 / COUNTRY COMPARISON</small><h3 id="comparison-heading">Compare the context</h3><p>Side-by-side measurements, with reporting years shown for every metric.</p></div></div>
      <form className="country-compare-controls" onSubmit={e => { e.preventDefault(); void loadComparison() }}>
        <label>COMPARE WITH <select value={compareCode} onChange={e => setCompareCode(e.target.value)}><option value="JP">Japan</option><option value="UA">Ukraine</option><option value="US">United States</option><option value="DE">Germany</option><option value="BR">Brazil</option><option value="ZA">South Africa</option></select></label>
        <button className="country-query-button" disabled={compareBusy || compareCode === context.country_code} type="submit">{compareBusy ? 'COMPARING…' : 'COMPARE COUNTRIES →'}</button>
      </form>
      {compareError && <p role="alert" className="feed-error">{compareError}</p>}
      {comparison && <Comparison left={context} right={comparison}/>}
    </section>
    <section className="country-insight-section" aria-labelledby="brief-heading">
      <div className="country-insight-heading"><div><small>03 / EVIDENCE-BACKED SIGNAL BRIEF</small><h3 id="brief-heading">{context.country_name} | Signal Brief</h3><p>Deterministic observations only. No automated threat assessment.</p></div></div>
      <div className="country-brief-grid">
        <div><h4>What we know</h4><p>{label}: {selectedMetric ? format(selectedMetric.value, selectedMetric.unit) : 'UNKNOWN'}, reported {selectedMetric?.observation_year ?? 'year unknown'}. Source: {context.source}.</p></div>
        <div><h4>What changed</h4><p>{first && last && delta !== null ? `From ${first.year} to ${last.year}, ${label.toLowerCase()} ${delta >= 0 ? 'increased' : 'decreased'} by ${format(Math.abs(delta), trend?.unit ?? '')}${pct !== null ? ` (${Math.abs(pct).toFixed(1)}%)` : ''}. This is a historical change, not a forecast.` : 'Not enough verified historical data to describe a change.'}</p></div>
        <div><h4>What needs attention</h4><p>{context.freshness.replaceAll('_',' ')} overall; metrics have different observation years. Review source coverage, collection dates, and any unknown values before interpreting trends.</p></div>
        <div><h4>Next action</h4><p>Compare another country, inspect source years, or open Global Monitor to examine separately sourced live events. No causal link is asserted.</p></div>
      </div>
      <p className="country-brief-disclaimer">STATISTICAL CONTEXT · NOT LIVE OBSERVATION · HUMAN REVIEW REQUIRED</p>
    </section>
  </div>
}
