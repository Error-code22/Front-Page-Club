import { useSyncExternalStore } from 'react';
import { cn } from './cn';

const listeners = new Set<() => void>();
let handlerBound = false;

function onConnectivityChange(): void {
  const next = Array.from(listeners);
  for (const fn of next) fn();
}

function ensureBound(): void {
  if (handlerBound || typeof window === 'undefined') return;
  handlerBound = true;
  window.addEventListener('online', onConnectivityChange);
  window.addEventListener('offline', onConnectivityChange);
}

function getSnapshot(): boolean {
  return typeof navigator !== 'undefined' ? navigator.onLine : true;
}

function subscribe(callback: () => void): () => void {
  ensureBound();
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
    if (listeners.size === 0 && typeof window !== 'undefined') {
      window.removeEventListener('online', onConnectivityChange);
      window.removeEventListener('offline', onConnectivityChange);
      handlerBound = false;
    }
  };
}

export function OfflineBadge({ className }: { className?: string }): JSX.Element {
  const online = useSyncExternalStore(subscribe, getSnapshot, () => true);
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold leading-none',
        online
          ? 'border-success/40 bg-success/20 text-success'
          : 'border-danger/40 bg-danger/20 text-danger',
        className,
      )}
      role="status"
      aria-live="polite"
    >
      <span className="relative flex h-1.5 w-1.5 rounded-full">
        <span className="absolute inset-0 rounded-full animate-pulse opacity-50" />
        <span className={`relative rounded-full ${online ? 'bg-success' : 'bg-danger'}`} />
      </span>
      {online ? 'Online' : 'Offline'}
    </span>
  );
}
