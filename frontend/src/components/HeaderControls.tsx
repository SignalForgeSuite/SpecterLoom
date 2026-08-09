export function HeaderControls() {
  return (
    <header className="command-header w-full h-auto min-h-[76px] flex flex-wrap md:flex-nowrap items-center justify-between gap-4 p-5 bg-slate-950/80 backdrop-blur-2xl border-b border-white/[0.1] rounded-t-2xl relative z-10">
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
          <button className="inline-flex items-center justify-center bg-gradient-to-r from-rose-600 to-rose-700 font-extrabold uppercase tracking-[0.15em] text-[11px] px-5 py-2.5 rounded-xl border border-rose-500/20 text-white shadow-[0_0_25px_rgba(225,29,72,0.25)] hover:scale-[1.02] active:scale-[0.98] transition-all duration-200 cursor-pointer" type="button">[ENGAGE TRANSFORMS]</button>
        </div>
        <p className="adapter-status">[awaiting python fastapi adapter configuration]</p>
      </form>
    </header>
  )
}
