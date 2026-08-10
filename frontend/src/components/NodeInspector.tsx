const registrySections = [
  'Fact Ledger',
  'Observation Stream',
  'SHA-256 Hash Verification Tracker',
] as const

export function NodeInspector() {
  return (
    <aside className="node-inspector bg-[#0a1220]/48 backdrop-blur-2xl border border-cyan-100/[0.14] rounded-2xl shadow-[inset_0_1px_1px_rgba(255,255,255,0.10),0_18px_45px_rgba(0,0,0,0.5),0_0_24px_rgba(56,189,248,0.04)] relative z-10" aria-labelledby="inspector-title">
      <header className="panel-heading inspector-heading">
        <div>
          <span className="eyebrow">REGISTRY // NULL</span>
          <h2 className="text-[15px] font-bold tracking-wide text-slate-100" id="inspector-title">SpecterLoom Node Inspector</h2>
        </div>
      </header>
      <div className="inspector-content">
        {registrySections.map((section, index) => (
          <section className="registry-section" key={section}>
            <div className="registry-title">
              <span>0{index + 1}</span>
              <h3>{section}</h3>
            </div>
            <p className="font-mono text-[12px] text-slate-500">No persisted node selected.</p>
          </section>
        ))}
      </div>
      <footer className="inspector-footer">SELECTED ENTITY // NONE</footer>
    </aside>
  )
}
