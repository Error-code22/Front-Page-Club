import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from './cn';

export type ToastVariant = 'info' | 'success' | 'error' | 'warning';

export interface ToastApi {
  show: (message: string, variant?: ToastVariant, durationMs?: number) => void;
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
  warning: (message: string) => void;
}

interface ToastItem {
  id: string;
  message: string;
  variant: ToastVariant;
  durationMs?: number;
}

interface ToastContextValue {
  toasts: ToastItem[];
  addToast: (item: Omit<ToastItem, 'id'>) => void;
  removeToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const DEFAULT_DURATION = 3500;
const ERROR_DURATION = 6000;

function variantBg(variant: ToastVariant) {
  const map: Record<ToastVariant, string> = {
    info: 'bg-blue/20 text-blue-600 dark:text-blue-400',
    success: 'bg-success/20 text-success-600 dark:text-success-400',
    warning: 'bg-warning/20 text-warning-600 dark:text-warning-400',
    error: 'bg-danger/20 text-danger',
  };
  return map[variant];
}

export function ToastProvider({ children }: { children: React.ReactNode }): JSX.Element {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const addToastInternal = useCallback(
    (item: Omit<ToastItem, 'id'>) => {
      const id =
        typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : String(Date.now() + Math.random());
      const next = [...toasts, { ...item, id }].slice(-5);
      setToasts(next);
      return id;
    },
    [toasts],
  );

  const removeToast = useCallback((id: string) => {
    setToasts((current) => current.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(
    (item: Omit<ToastItem, 'id'>) => {
      const id = addToastInternal(item);
      const duration =
        item.variant === 'error' ? ERROR_DURATION : (item.durationMs ?? DEFAULT_DURATION);
      setTimeout(() => removeToast(id), duration);
    },
    [addToastInternal, removeToast],
  );

  const value = useMemo(() => ({ toasts, addToast, removeToast }), [toasts, addToast, removeToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="fixed bottom-20 sm:bottom-6 left-1/2 -translate-x-1/2 z-[60] flex flex-col gap-2 pointer-events-none">
        {toasts.map((t) => {
          const bg = variantBg(t.variant);
          return createPortal(
            <div
              key={t.id}
              className={cn(
                'flex items-start gap-3 rounded-xl border border-white/10 px-4 py-3 shadow-2xl pointer-events-auto',
                bg,
              )}
              role={t.variant === 'error' ? 'alert' : 'status'}
              aria-live="polite"
              onClick={() => removeToast(t.id)}
            >
              <div className="flex-shrink-0 mt-1">
                {t.variant === 'success'
                  ? '✔'
                  : t.variant === 'error'
                    ? '✖'
                    : t.variant === 'warning'
                      ? '⚠'
                      : 'ℹ'}
              </div>
              <div className="text-sm leading-none">
                <span className={t.variant === 'error' ? 'text-danger' : 'text-fg'}>
                  {t.message}
                </span>
              </div>
            </div>,
            document.body,
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within ToastProvider');
  }
  const show = useCallback(
    (message: string, variant: ToastVariant = 'info', durationMs?: number) => {
      ctx.addToast({ message, variant, durationMs });
    },
    [ctx],
  );
  const success = useCallback(
    (message: string) => ctx.addToast({ message, variant: 'success' }),
    [ctx],
  );
  const error = useCallback(
    (message: string) => ctx.addToast({ message, variant: 'error' }),
    [ctx],
  );
  const info = useCallback((message: string) => ctx.addToast({ message, variant: 'info' }), [ctx]);
  const warning = useCallback(
    (message: string) => ctx.addToast({ message, variant: 'warning' }),
    [ctx],
  );
  return { show, success, error, info, warning };
}
