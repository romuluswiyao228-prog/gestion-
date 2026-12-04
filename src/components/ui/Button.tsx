import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react'

type Variant = 'primary' | 'outline'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  children: ReactNode
  ref?: Ref<HTMLButtonElement>
}

export function Button({ variant = 'primary', className = '', children, ref, ...rest }: ButtonProps) {
  const cls = variant === 'primary' ? 'btn-primary' : 'btn-outline'
  return (
    <button ref={ref} className={`btn ${cls} ${className}`} {...rest}>
      {children}
    </button>
  )
}
