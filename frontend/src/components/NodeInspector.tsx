const registrySections = [
  'Fact Ledger',
  'Observation Stream',
  'SHA-256 Hash Verification Tracker',
] as const

export function NodeInspector() {
  return (
    <aside className="node-inspector relative z-10 bg-slate-950/60 backdrop-blur-3xl border border-white/[0.15] shadow-[inset_0_1px_2px_rgba(255,255,255,0.15),0_16px_48px_rgba(0,0,0,0.7)]" aria-labelledby="inspector-title">
      <header className="panel-heading inspector-heading">
        <div>
          <span className="eyebrow">REGISTRY // NULL</span>
          <h2 className="font-sans text-xl font-black uppercase tracking-loose text-white" id="inspector-title">SpecterLoom Node Inspector</h2>
        </div>
      </header>
      <div className="inspector-content">
        {registrySections.map((section, index) => (
          <section className="registry-section" key={section}>
            <div className="registry-title">
              <span>0{index + 1}</span>
              <h3>{section}</h3>
            </div>
            <p className="font-mono text-xs md:text-sm font-medium text-zinc-300 leading-6">No persisted node selected.</p>
          </section>
        ))}
      </div>
      <footer className="inspector-footer">SELECTED ENTITY // NONE</footer>
    </aside>
  )
}
