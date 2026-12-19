import { createPortal } from 'react-dom';
import { useEffect } from 'react';
import { cn } from './cn';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg';
  fullHeight?: boolean;
}

export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
  size = 'md',
  fullHeight,
}: SheetProps): JSX.Element | null {
  const sizes = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl' };

  useEffect(() => {
    function onKeydown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKeydown);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeydown);
      document.body.style.overflow = '';
    };
  }, [onClose]);

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center p-4 sm:p-6 bg-black/60 backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          'relative flex flex-col bg-surface rounded-t-2xl sm:rounded-2xl shadow-2xl border border-border animate-slide-up min-h-[40vh]',
          fullHeight ? 'h-[92vh]' : sizes[size],
          'sm:max-h-[90vh]',
        )}
      >
        {title && (
          <div className="flex items-center gap-2 border-b border-border px-5 pt-4 pb-3">
            <h2 className="flex-1 text-lg sm:text-xl font-semibold text-fg">{title}</h2>
            <button
              type="button"
              aria-label="Close"
              onClick={onClose}
              className="-ml-2 p-1 text-muted hover:text-fg focus:outline-none"
            >
              ✕
            </button>
          </div>
        )}
        <div className="overflow-y-auto flex-1 p-4 sm:p-5">{children}</div>
        {footer && <div className="border-t border-border bg-surface-2 p-4 sm:p-5">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
