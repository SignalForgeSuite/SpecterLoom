export function HeaderControls() {
  return (
    <header className="command-header bg-slate-950/60 backdrop-blur-3xl border border-white/[0.15] shadow-[inset_0_1px_2px_rgba(255,255,255,0.15),0_16px_48px_rgba(0,0,0,0.7)]">
      <div className="case-block">
        <span className="eyebrow">ACTIVE CASE</span>
        <strong>case_id: unassigned_active_file</strong>
      </div>

      <div className="authority-badge">[AUTHENTICATED // SUPERUSER]</div>

      <form className="target-control" onSubmit={(event) => event.preventDefault()}>
        <label className="font-mono text-xs md:text-sm font-semibold text-slate-300" htmlFor="target-domain">Target Domain Discovery Input</label>
        <div className="target-control-row">
          <input
            id="target-domain"
            name="target-domain"
            type="text"
            inputMode="url"
            autoComplete="off"
            placeholder="enter target domain (e.g., target.com)"
          />
          <button className="bg-gradient-to-r from-rose-600 to-rose-700 hover:from-rose-500 hover:to-rose-600 font-extrabold uppercase tracking-[0.2em] text-xs px-6 py-3.5 rounded-xl border border-rose-500/30 text-white shadow-[0_0_30px_rgba(225,29,72,0.3)] hover:scale-[1.03] transition-all duration-300 cursor-pointer" type="button">[ENGAGE TRANSFORMS]</button>
        </div>
        <p className="adapter-status">[awaiting python fastapi adapter configuration]</p>
      </form>
    </header>
  )
}
