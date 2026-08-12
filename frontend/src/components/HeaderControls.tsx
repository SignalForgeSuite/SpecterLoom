import { useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import type { Investigation, TransformStatus } from '../api'

interface Props { status: TransformStatus; error: string | null; investigation: Investigation | null; onEditCase: () => void; onEngage: (domain: string) => Promise<void>; onUploadImage: (file: File) => Promise<void>; onAddEntity: () => void }

export function HeaderControls({ status, error, investigation, onEditCase, onEngage, onUploadImage, onAddEntity }: Props) {
  const [target, setTarget] = useState('')
  const imageInput = useRef<HTMLInputElement>(null)
  const domain = target.trim()
  const running = status === 'RUNNING'
  const investigationId = investigation?.id ?? null
  const submit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); if (domain && !running) void onEngage(domain) }
  const selectImage = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) void onUploadImage(file).finally(() => { event.target.value = '' })
  }
  return (
    <header className="command-header w-full h-auto min-h-[84px] flex flex-wrap xl:flex-nowrap items-center gap-5 px-5 py-4 bg-slate-950/45 backdrop-blur-2xl border border-cyan-100/[0.14] rounded-2xl shadow-[inset_0_1px_1px_rgba(255,255,255,0.10),0_18px_45px_rgba(0,0,0,0.5),0_0_24px_rgba(56,189,248,0.04)] relative z-10">
      <div className="case-block">
        <span className="eyebrow">ACTIVE CASE</span>
        {investigation ? <button type="button" className="active-case-button" onClick={onEditCase} title="Edit active case metadata"><strong>{investigation.name || investigation.target}</strong><small>CASE {investigation.id} · {investigation.status}</small></button> : <strong>unassigned_active_file</strong>}
      </div>

      <div className="authority-badge">[AUTHENTICATED // SUPERUSER]</div>
      <div className="image-ingest-control">
        <input ref={imageInput} type="file" accept="image/jpeg,image/png,image/webp" onChange={selectImage} hidden />
        <button type="button" disabled={!investigationId || running} onClick={() => imageInput.current?.click()} title={investigationId ? 'Add JPEG, PNG, or WEBP (25 MB maximum)' : 'Open an investigation first'}>ADD IMAGE</button>
      </div>
      <div className="image-ingest-control">
        <button type="button" disabled={!investigationId || running} onClick={onAddEntity} title={investigationId ? 'Add a supported entity to this case' : 'Open an investigation first'}>ADD ENTITY</button>
      </div>

      <form className="target-control" onSubmit={submit}>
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
            value={target}
            onChange={(event) => setTarget(event.target.value)}
            disabled={running}
          />
          <button className="h-11 bg-gradient-to-r from-rose-600 to-rose-700 font-extrabold uppercase tracking-[0.16em] text-[11px] px-6 rounded-xl border border-rose-400/20 text-white shadow-[0_0_25px_rgba(225,29,72,0.22)] transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-70" type="submit" disabled={!domain || running} aria-describedby="adapter-status">{running ? 'RUNNING' : 'ENGAGE TRANSFORMS'}</button>
        </div>
        <p className={`adapter-status status-${status.toLowerCase()}`} id="adapter-status" role={error ? 'alert' : 'status'}>[{status}] {error ?? (status === 'SUCCESS' ? 'persisted DNS graph received' : running ? 'executing DNS adapter' : 'adapter ready')}</p>
      </form>
    </header>
  )
}
