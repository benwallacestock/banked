import { Button as BaseButton } from '@base-ui/react/button'
import type { ComponentProps } from 'react'

export interface IconButtonProps extends ComponentProps<'button'> {
  // Icon-only, so the label is required.
  'aria-label': string
  size?: 44 | 48
  // The app bar's look: no border or fill, a surface circle behind the icon
  // when pressed (focus has the app's ring). Otherwise bordered, as in the
  // bottom bar.
  plain?: boolean
}

export function IconButton({ size = 44, plain = false, className = '', type = 'button', ...props }: IconButtonProps) {
  const look = plain
    ? 'rounded-full border-0 enabled:hover:bg-surface active:bg-surface'
    : 'rounded-lg border border-border enabled:hover:bg-surface'
  return (
    <BaseButton
      type={type}
      className={`${size === 44 ? 'size-11' : 'size-12'} flex shrink-0 items-center justify-center bg-transparent p-0 text-text transition-colors duration-150 disabled:opacity-35 ${look} ${className}`}
      {...props}
    />
  )
}
