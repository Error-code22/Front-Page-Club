import { cn } from './cn';

export interface BadgeProps {
  children: React.ReactNode;
  color?: 'gray' | 'green' | 'amber' | 'red' | 'blue' | 'purple' | 'brand';
  size?: 'sm' | 'md';
  className?: string;
}

export function Badge({
  children,
  color = 'gray',
  size = 'sm',
  className,
}: BadgeProps): JSX.Element {
  const colors: Record<string, string> = {
    gray: 'bg-surface-3 text-fg',
    green: 'bg-success/20 text-success-600 dark:text-success-400',
    amber: 'bg-warning/20 text-warning-600 dark:text-warning-400',
    red: 'bg-danger/20 text-danger',
    blue: 'bg-blue/20 text-blue-600 dark:text-blue-400',
    purple: 'bg-purple/20 text-purple-600 dark:text-purple-400',
    brand: 'bg-brand text-brand-fg',
  };
  const sizes: Record<string, string> = {
    sm: 'text-[11px] px-2 py-0.5 leading-none',
    md: 'text-sm px-3 py-1 leading-none',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full font-semibold',
        colors[color],
        sizes[size],
        className,
      )}
    >
      {children}
    </span>
  );
}
