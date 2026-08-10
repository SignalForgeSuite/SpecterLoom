const navigationGroups = [
  { label: 'ADMIN', items: ['Calendar', 'Files'] },
  { label: 'KCL', items: ['Projects', 'Docs'] },
  { label: 'PERSONAL', items: ['Archive'] },
  { label: 'SYSTEM', items: ['Machine Status', 'Adapters'] },
] as const

interface Props { onOpenHistory: () => void }

export function NavigationRail({ onOpenHistory }: Props) {
  return (
    <nav className="navigation-rail bg-[#0a1220]/48 backdrop-blur-2xl border border-cyan-100/[0.14] rounded-2xl shadow-[inset_0_1px_1px_rgba(255,255,255,0.10),0_18px_45px_rgba(0,0,0,0.5),0_0_24px_rgba(56,189,248,0.04)] relative z-10 font-mono" aria-label="System navigation">
      <div className="rail-mark" aria-hidden="true">SL<span>02</span></div>
      <section className="nav-group">
        <h2>CASES</h2>
        <button type="button" onClick={onOpenHistory}>Investigation History</button>
      </section>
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
