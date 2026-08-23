import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react'

type SurfaceProps = { children: ReactNode; className?: string; as?: 'div' | 'section' | 'article' }

export function GlassPanel({ children, className = '', as: Element = 'section' }: SurfaceProps) {
  return <Element className={`glass-panel ${className}`.trim()}>{children}</Element>
}

export function GlassCard({ children, className = '', as: Element = 'article' }: SurfaceProps) {
  return <Element className={`glass-card ${className}`.trim()}>{children}</Element>
}

export function StatusChip({ children, state = 'neutral' }: { children: ReactNode; state?: 'positive' | 'warning' | 'danger' | 'neutral' }) {
  return <span className="shared-status-chip" data-tone={state}>{children}</span>
}

export function PrimaryButton({ className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button className={`button button-primary ${className}`.trim()} {...props} />
}

export function SecondaryButton({ className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button className={`button button-secondary ${className}`.trim()} {...props} />
}

export function TextInput({ label, className = '', ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return <label className="text-input"><span>{label}</span><input className={className} {...props} /></label>
}

export function SectionHeader({ eyebrow, title, description }: { eyebrow?: string; title: string; description?: string }) {
  return <header className="section-header">{eyebrow && <p className="eyebrow">{eyebrow}</p>}<h1>{title}</h1>{description && <p>{description}</p>}</header>
}

export function AppAtmosphere({ variant = 'default' }: { variant?: 'default' | 'login' | 'monitor' }) {
  return <div className="app-atmosphere" data-variant={variant} aria-hidden="true"><i /><i /><i /></div>
}
