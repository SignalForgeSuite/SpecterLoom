import { cn } from './utils'

export function Separator({ className = '', orientation = 'horizontal' }: { className?: string; orientation?: 'horizontal' | 'vertical' }) {
  return <div role="separator" aria-orientation={orientation} className={cn('sl-separator', orientation === 'vertical' ? 'sl-separator-vertical' : 'sl-separator-horizontal', className)} />
}
