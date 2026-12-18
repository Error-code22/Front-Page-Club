import { useEffect } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from '@/auth';
import { ToastProvider } from '@/components';
import { useDevicePreferences } from '@/db/hooks';
import { applyTheme } from '@/lib/preferences';
import { ErrorBoundary } from '@/app/ErrorBoundary';
import { ensureServiceWorker } from '@/app/swRegistration';
import { AppRoutes } from '@/routes';

/** Applies the per-device theme (dark default) whenever preferences change. */
function ThemeSync(): null {
  const { theme } = useDevicePreferences();
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);
  return null;
}

export default function App(): JSX.Element {
  useEffect(() => {
    void ensureServiceWorker();
    try {
      void navigator.storage?.persist?.();
    } catch {
      // Storage API unavailable — StorageWarning handles the visible hint.
    }
  }, []);

  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <ThemeSync />
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
