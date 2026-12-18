import { cn } from './cn';

export function Skeleton({ className }: { className?: string }): JSX.Element {
  return (
    <div className={cn('animate-pulse rounded-lg bg-surface-2 h-14 w-full', className)} />
  );
}

export function SkeletonRows({ count = 4, className }: { count?: number; className?: string }): JSX.Element {
  return (
    <div className={cn('flex flex-col gap-3', className)}>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="animate-pulse rounded-lg bg-surface-2 h-14 w-full" />
      ))}
    </div>
  );
}
