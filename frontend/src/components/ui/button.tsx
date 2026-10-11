import { forwardRef, type ButtonHTMLAttributes } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from './utils'

const buttonVariants = cva('sl-button', {
  variants: {
    variant: {
      primary: 'sl-button-primary',
      secondary: 'sl-button-secondary',
      ghost: 'sl-button-ghost',
      danger: 'sl-button-danger',
    },
    size: {
      default: 'sl-button-default',
      sm: 'sl-button-sm',
      lg: 'sl-button-lg',
      icon: 'sl-button-icon',
    },
  },
  defaultVariants: { variant: 'primary', size: 'default' },
})

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, ...props }, ref) => (
  <button ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...props} />
))
Button.displayName = 'Button'
