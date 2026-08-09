const navigationGroups = [
  { label: 'ADMIN', items: ['Calendar', 'Files'] },
  { label: 'KCL', items: ['Projects', 'Docs'] },
  { label: 'PERSONAL', items: ['Archive'] },
  { label: 'SYSTEM', items: ['Machine Status', 'Adapters'] },
] as const

export function NavigationRail() {
  return (
    <nav className="navigation-rail" aria-label="System navigation">
      <div className="rail-mark" aria-hidden="true">SL<span>02</span></div>
      {navigationGroups.map((group) => (
        <section className="nav-group" key={group.label}>
          <h2>{group.label}</h2>
          {group.items.map((item) => (
            <button type="button" key={item}>{item}</button>
          ))}
        </section>
      ))}
    </nav>
  )
}
