import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react'
import { CheckCircle2, CircleAlert, CircleHelp, Clock3, WifiOff } from 'lucide-react'
import { Button } from './button'
import { Input } from './input'
import { Label } from './label'

type SurfaceProps = { children: ReactNode; className?: string; as?: 'div' | 'section' | 'article' }

export function GlassPanel({ children, className = '', as: Element = 'section' }: SurfaceProps) {
  return <Element className={`glass-panel ${className}`.trim()}>{children}</Element>
}

export function GlassCard({ children, className = '', as: Element = 'article' }: SurfaceProps) {
  return <Element className={`glass-card ${className}`.trim()}>{children}</Element>
}

export type OperationalState = 'live' | 'cached' | 'stale' | 'degraded' | 'offline' | 'verified' | 'unverified' | 'unknown' | 'lost' | 'positive' | 'warning' | 'danger' | 'neutral'

const stateIcons: Record<OperationalState, typeof CheckCircle2> = { live: CheckCircle2, verified: CheckCircle2, positive: CheckCircle2, cached: Clock3, stale: Clock3, unverified: CircleAlert, warning: CircleAlert, degraded: CircleAlert, offline: WifiOff, lost: WifiOff, unknown: CircleHelp, neutral: CircleHelp, danger: WifiOff }

export function StatusChip({ children, state = 'neutral' }: { children: ReactNode; state?: OperationalState }) {
  const Icon = stateIcons[state]
  return <span className="shared-status-chip" data-tone={state} data-state={state}><Icon aria-hidden="true" size={13} strokeWidth={1.8} /><span>{children}</span></span>
}

export function PrimaryButton({ className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <Button variant="primary" className={`button button-primary ${className}`.trim()} {...props} />
}

export function SecondaryButton({ className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <Button variant="secondary" className={`button button-secondary ${className}`.trim()} {...props} />
}

export function TextInput({ label, className = '', ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  const id = props.id ?? `field-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
  return <Label className="text-input" htmlFor={id}><span>{label}</span><Input id={id} className={className} {...props} /></Label>
}

export function SectionHeader({ eyebrow, title, description }: { eyebrow?: string; title: string; description?: string }) {
  return <header className="section-header">{eyebrow && <p className="eyebrow">{eyebrow}</p>}<h1>{title}</h1>{description && <p>{description}</p>}</header>
}

export function AppAtmosphere({ variant = 'default' }: { variant?: 'default' | 'login' | 'monitor' }) {
  return <div className="app-atmosphere" data-variant={variant} aria-hidden="true"><i /><i /><i /></div>
}
