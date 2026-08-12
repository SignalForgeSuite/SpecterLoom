import { useState } from 'react'
import { ENTITY_TYPES, ENTITY_VISUALS } from '../graph/entityVisuals'

export function EntityLegend() {
  const [expanded, setExpanded] = useState(false)
  return (
    <aside className="entity-legend" aria-label="Entity legend">
      <button type="button" className="entity-legend-toggle" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
        <span>ENTITY LEGEND</span><span aria-hidden="true">{expanded ? '−' : '+'}</span>
      </button>
      {expanded && <div className="entity-legend-list">
        {ENTITY_TYPES.map((type) => { const visual = ENTITY_VISUALS[type]; return (
          <div className="entity-legend-row" key={type}><span className="entity-legend-marker" style={{ color: visual.color }} aria-hidden="true">{visual.legendSymbol}</span><span>{visual.label}</span></div>
        ) })}
      </div>}
    </aside>
  )
}
