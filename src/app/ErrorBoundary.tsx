import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { dismissBootSplash } from '@/lib/bootSplash';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Top-level error boundary: shows a friendly fallback instead of a blank
 * screen, with a reload button. Local data stays intact in IndexedDB.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Keep diagnostics in the console only (never log customer data).
    console.error('Front Page Club crashed:', error.message, info.componentStack);
    dismissBootSplash();
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  private handleRetry = (): void => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="flex min-h-screen items-center justify-center bg-bg p-6 text-fg">
        <div className="w-full max-w-sm rounded-2xl border border-border bg-surface p-6 text-center shadow-xl">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-danger/15 text-danger">
            <AlertTriangle className="h-7 w-7" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-xl font-bold text-fg">Something went wrong</h1>
          <p className="mt-2 text-sm text-muted">
            The app hit an unexpected error. Your sales and stock data are saved on this device —
            reload to continue.
          </p>
          <p className="mt-3 break-words rounded-lg bg-surface-2 px-3 py-2 text-xs text-muted">
            {error.message || 'Unknown error'}
          </p>
          <div className="mt-5 flex flex-col gap-2">
            <button
              type="button"
              onClick={this.handleReload}
              className="min-h-tap w-full rounded-xl bg-brand px-4 text-base font-semibold text-brand-fg"
            >
              Reload app
            </button>
            <button
              type="button"
              onClick={this.handleRetry}
              className="min-h-tap w-full rounded-xl border border-border px-4 text-base font-semibold text-fg"
            >
              Try again
            </button>
          </div>
        </div>
      </div>
    );
  }
}
