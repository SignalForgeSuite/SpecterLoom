export function HeaderControls() {
  return (
    <header className="command-header w-full h-auto min-h-[84px] flex flex-wrap xl:flex-nowrap items-center gap-5 px-5 py-4 bg-slate-950/45 backdrop-blur-2xl border border-cyan-100/[0.14] rounded-2xl shadow-[inset_0_1px_1px_rgba(255,255,255,0.10),0_18px_45px_rgba(0,0,0,0.5),0_0_24px_rgba(56,189,248,0.04)] relative z-10">
      <div className="case-block">
        <span className="eyebrow">ACTIVE CASE</span>
        <strong>case_id: unassigned_active_file</strong>
      </div>

      <div className="authority-badge">[AUTHENTICATED // SUPERUSER]</div>

      <form className="target-control" onSubmit={(event) => event.preventDefault()}>
        <label className="font-mono text-sm tracking-wide text-slate-200" htmlFor="target-domain">Target Domain Discovery Input</label>
        <div className="target-control-row flex flex-wrap sm:flex-nowrap gap-2">
          <input
            id="target-domain"
            name="target-domain"
            type="text"
            inputMode="url"
            autoComplete="off"
            placeholder="enter target domain (e.g., target.com)"
            className="h-11 flex-1 min-w-[260px] rounded-xl border border-white/10 bg-black/25 px-4 font-mono text-sm text-slate-100 placeholder:text-slate-600 outline-none transition-all duration-200 focus:border-cyan-400/30 focus:ring-1 focus:ring-cyan-400/10 focus:shadow-[0_0_24px_rgba(34,211,238,0.05)]"
          />
          <button className="h-11 bg-gradient-to-r from-rose-600 to-rose-700 font-extrabold uppercase tracking-[0.16em] text-[11px] px-6 rounded-xl border border-rose-400/20 text-white shadow-[0_0_25px_rgba(225,29,72,0.22)] transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-70" type="submit" disabled aria-describedby="adapter-status">ENGAGE TRANSFORMS</button>
        </div>
        <p className="adapter-status" id="adapter-status">[awaiting python fastapi adapter configuration]</p>
      </form>
    </header>
  )
}
