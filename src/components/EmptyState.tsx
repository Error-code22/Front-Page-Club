import { cn } from './cn';

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: EmptyStateProps): JSX.Element {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-4 p-8 sm:p-12 text-center',
        className,
      )}
    >
      {icon && (
        <div className="flex items-center justify-center w-16 h-16 rounded-full bg-surface-2 text-muted">
          {icon}
        </div>
      )}
      <h3 className="text-lg sm:text-xl font-semibold text-fg">{title}</h3>
      {description && <p className="text-sm text-muted max-w-[320px]">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
