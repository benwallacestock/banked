import { Button as BaseButton } from '@base-ui/react/button'
import type { ComponentProps } from 'react'

type Variant = 'primary' | 'secondary' | 'bust'

const VARIANTS: Record<Variant, string> = {
  primary:
    'border-0 bg-text text-bg font-semibold text-body enabled:hover:bg-soft disabled:bg-track disabled:text-muted',
  secondary:
    'border border-border bg-transparent text-text font-medium text-button enabled:hover:bg-surface disabled:text-muted',
  bust: 'border border-border bg-transparent text-danger font-semibold text-button enabled:hover:bg-surface disabled:opacity-35',
}

export interface ButtonProps extends ComponentProps<'button'> {
  variant?: Variant
  // 48px by default (primary and bottom-bar buttons); 44px for the smaller
  // buttons inside a panel.
  size?: 'md' | 'sm'
}

// A button's look, for a link that should look like one (the landing page's
// "Open the app").
export function buttonClass(variant: Variant = 'secondary', size: 'md' | 'sm' = 'md'): string {
  return `${size === 'md' ? 'h-12' : 'h-11'} rounded-lg px-3 transition-colors duration-150 ${VARIANTS[variant]}`
}

export function Button({ variant = 'secondary', size = 'md', className = '', type = 'button', ...props }: ButtonProps) {
  return <BaseButton type={type} className={`${buttonClass(variant, size)} ${className}`} {...props} />
}
