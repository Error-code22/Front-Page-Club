import type { ReactNode } from 'react';
import { cn } from './cn';

export type IconButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';
export type IconButtonSize = 'sm' | 'md' | 'lg';

export interface IconButtonProps extends Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  'children'
> {
  label: string;
  icon: ReactNode;
  variant?: IconButtonVariant;
  size?: IconButtonSize;
}

export function IconButton({
  label,
  icon,
  variant = 'ghost',
  size = 'md',
  className,
  disabled,
  ...rest
}: IconButtonProps): JSX.Element {
  const base =
    'inline-flex items-center justify-center rounded-xl font-semibold transition-colors active:scale-95 ' +
    'disabled:opacity-60 disabled:pointer-events-none';

  const variants: Record<IconButtonVariant, string> = {
    primary: 'bg-brand text-brand-fg',
    secondary: 'bg-surface-3 text-fg border border-border',
    danger: 'bg-danger text-white',
    ghost: 'text-fg hover:bg-surface-2',
  };

  const sizes: Record<IconButtonSize, string> = {
    sm: 'w-10 h-10 min-w-10 min-h-[40px] text-sm',
    md: 'w-12 h-12 min-w-12 min-h-tap text-base',
    lg: 'w-14 h-14 min-w-14 min-h-[56px] text-lg',
  };

  return (
    <button
      type={rest.type ?? 'button'}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={cn(base, variants[variant], sizes[size], className)}
      {...rest}
    >
      <span className="sr-only">{label}</span>
      {icon}
    </button>
  );
}
