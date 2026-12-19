import { Link } from 'react-router-dom';
import { cn } from './cn';

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  backTo?: string;
  actions?: React.ReactNode;
  className?: string;
}

export function PageHeader({
  title,
  subtitle,
  backTo,
  actions,
  className,
}: PageHeaderProps): JSX.Element {
  return (
    <header
      className={cn(
        'flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 sm:pb-6',
        className,
      )}
    >
      <div className="flex items-center gap-3">
        {backTo && (
          <Link
            to={backTo}
            className="min-h-tap flex items-center gap-2 p-1.5 text-muted hover:text-fg focus:outline-none rounded-xl active:bg-surface-2 transition-colors"
            aria-label="Back"
          >
            <span className="sr-only">Back</span>
            <span>←</span>
          </Link>
        )}
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-fg tracking-tight">{title}</h1>
          {subtitle && <p className="text-sm text-muted">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </header>
  );
}
