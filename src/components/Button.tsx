import type { ReactNode } from 'react';
import { cn } from './cn';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'success';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  fullWidth?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading,
  fullWidth,
  leftIcon,
  rightIcon,
  children,
  className,
  disabled,
  ...rest
}: ButtonProps): JSX.Element {
  const base =
    'inline-flex items-center justify-center gap-2 rounded-xl font-semibold ' +
    'transition-colors active:scale-95 focus:outline-none disabled:opacity-60 disabled:pointer-events-none';

  const variants: Record<ButtonVariant, string> = {
    primary: 'bg-brand text-brand-fg',
    secondary: 'bg-surface-3 text-fg border border-border',
    danger: 'bg-danger text-white',
    ghost: 'text-fg hover:bg-surface-2',
    success: 'bg-success text-white',
  };

  const sizes: Record<ButtonSize, string> = {
    sm: 'h-10 px-3 text-sm',
    md: 'min-h-tap px-4 text-base',
    lg: 'min-h-[56px] px-6 text-lg',
  };

  const spinner = loading ? (
    <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path
        className="opacity-75"
        fill="currentColor"
        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
      />
    </svg>
  ) : null;

  return (
    <button
      type={rest.type ?? 'button'}
      disabled={disabled || loading}
      className={cn(base, variants[variant], sizes[size], fullWidth && 'w-full', className)}
      {...rest}
    >
      {spinner}
      {loading && children === null
        ? null
        : leftIcon && <span className={!rightIcon ? 'mr-1' : ''}>{leftIcon}</span>}
      {children !== undefined && children !== null && <span>{children}</span>}
      {rightIcon && <span className="ml-1">{rightIcon}</span>}
    </button>
  );
}
