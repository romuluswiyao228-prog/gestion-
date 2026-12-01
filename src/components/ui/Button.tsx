import type { ButtonHTMLAttributes, ReactNode } from 'react'

type Variant = 'primary' | 'outline'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  children: ReactNode
}

export function Button({ variant = 'primary', className = '', children, ...rest }: ButtonProps) {
  const cls = variant === 'primary' ? 'btn-primary' : 'btn-outline'
  return (
    <button className={`btn ${cls} ${className}`} {...rest}>
      {children}
    </button>
  )
}
