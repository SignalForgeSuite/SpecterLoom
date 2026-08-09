const navigationGroups = [
  { label: 'ADMIN', items: ['Calendar', 'Files'] },
  { label: 'KCL', items: ['Projects', 'Docs'] },
  { label: 'PERSONAL', items: ['Archive'] },
  { label: 'SYSTEM', items: ['Machine Status', 'Adapters'] },
] as const

export function NavigationRail() {
  return (
    <nav className="navigation-rail bg-[#070b12]/55 backdrop-blur-2xl border border-white/[0.10] rounded-2xl shadow-[inset_0_1px_1px_rgba(255,255,255,0.06),0_20px_50px_rgba(0,0,0,0.45)] relative z-10 font-mono" aria-label="System navigation">
      <div className="rail-mark" aria-hidden="true">SL<span>02</span></div>
      {navigationGroups.map((group) => (
        <section className="nav-group" key={group.label}>
          <h2>{group.label}</h2>
          {group.items.map((item) => (
            <button className="font-mono text-[13px] text-slate-300 hover:bg-white/[0.035] hover:text-slate-100 hover:translate-x-[2px] transition-all duration-200" type="button" key={item}>{item}</button>
          ))}
        </section>
      ))}
    </nav>
  )
}
