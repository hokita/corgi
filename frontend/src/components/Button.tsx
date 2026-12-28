import { forwardRef } from 'react'
import type { ButtonHTMLAttributes } from 'react'

type ButtonVariant = 'primary' | 'secondary' | 'icon'
type ButtonShape = 'control' | 'round'

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant: ButtonVariant
  shape?: ButtonShape
}

const BASE =
  'inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed'

const VARIANT: Record<ButtonVariant, string> = {
  primary:
    'border-none bg-accent text-white hover:bg-accent-hover not-aria-pressed:disabled:opacity-40',
  secondary:
    'border border-gray-300 bg-white text-gray-900 hover:bg-gray-50 disabled:text-gray-500 disabled:hover:bg-white',
  icon: 'border-none bg-transparent text-gray-900 hover:bg-gray-100 disabled:opacity-50',
}

const SHAPE: Record<ButtonShape, string> = {
  control: 'rounded-control',
  round: 'rounded-full',
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant, shape = 'control', type = 'button', className = '', ...rest },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      className={`${BASE} ${VARIANT[variant]} ${SHAPE[shape]} ${className}`}
      {...rest}
    />
  )
})

export default Button
