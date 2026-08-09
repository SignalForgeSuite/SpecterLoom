const navigationGroups = [
  { label: 'ADMIN', items: ['Calendar', 'Files'] },
  { label: 'KCL', items: ['Projects', 'Docs'] },
  { label: 'PERSONAL', items: ['Archive'] },
  { label: 'SYSTEM', items: ['Machine Status', 'Adapters'] },
] as const

export function NavigationRail() {
  return (
    <nav className="navigation-rail bg-slate-950/70 backdrop-blur-3xl border border-white/[0.12] rounded-2xl shadow-[inset_0_1px_2px_rgba(255,255,255,0.1),0_20px_50px_rgba(0,0,0,0.8)] relative z-10" aria-label="System navigation">
      <div className="rail-mark" aria-hidden="true">SL<span>02</span></div>
      {navigationGroups.map((group) => (
        <section className="nav-group" key={group.label}>
          <h2>{group.label}</h2>
          {group.items.map((item) => (
            <button className="font-mono text-sm font-bold tracking-widest text-slate-200 hover:text-cyan-400 transition-colors" type="button" key={item}>{item}</button>
          ))}
        </section>
      ))}
    </nav>
  )
}
