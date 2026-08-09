export function HeaderControls() {
  return (
    <header className="command-header">
      <div className="case-block">
        <span className="eyebrow">ACTIVE CASE</span>
        <strong>case_id: unassigned_active_file</strong>
      </div>

      <div className="authority-badge">[AUTHENTICATED // SUPERUSER]</div>

      <form className="target-control" onSubmit={(event) => event.preventDefault()}>
        <label htmlFor="target-domain">Target Domain Discovery Input</label>
        <div className="target-control-row">
          <input
            id="target-domain"
            name="target-domain"
            type="text"
            inputMode="url"
            autoComplete="off"
            placeholder="enter target domain (e.g., target.com)"
          />
          <button type="button" disabled>[ENGAGE TRANSFORMS]</button>
        </div>
        <p className="adapter-status">[awaiting python fastapi adapter configuration]</p>
      </form>
    </header>
  )
}
