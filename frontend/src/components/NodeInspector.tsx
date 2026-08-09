const registrySections = [
  'Fact Ledger',
  'Observation Stream',
  'SHA-256 Hash Verification Tracker',
] as const

export function NodeInspector() {
  return (
    <aside className="node-inspector" aria-labelledby="inspector-title">
      <header className="panel-heading inspector-heading">
        <div>
          <span className="eyebrow">REGISTRY // NULL</span>
          <h2 id="inspector-title">SpecterLoom Node Inspector</h2>
        </div>
      </header>
      <div className="inspector-content">
        {registrySections.map((section, index) => (
          <section className="registry-section" key={section}>
            <div className="registry-title">
              <span>0{index + 1}</span>
              <h3>{section}</h3>
            </div>
            <p>No persisted node selected.</p>
          </section>
        ))}
      </div>
      <footer className="inspector-footer">SELECTED ENTITY // NONE</footer>
    </aside>
  )
}
