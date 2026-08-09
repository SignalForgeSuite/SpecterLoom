const navigationGroups = [
  { label: 'ADMIN', items: ['Calendar', 'Files'] },
  { label: 'KCL', items: ['Projects', 'Docs'] },
  { label: 'PERSONAL', items: ['Archive'] },
  { label: 'SYSTEM', items: ['Machine Status', 'Adapters'] },
] as const

export function NavigationRail() {
  return (
    <nav className="navigation-rail relative z-10 bg-slate-950/60 backdrop-blur-3xl border border-white/[0.15] shadow-[inset_0_1px_2px_rgba(255,255,255,0.15),0_16px_48px_rgba(0,0,0,0.7)]" aria-label="System navigation">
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
