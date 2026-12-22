import { APP_NAME } from '@/lib/env';

/**
 * Branded full-screen loading state. Reuses the critical `.boot-splash` styles
 * declared inline in index.html, so the hand-off from the static boot splash
 * to React is seamless (same logo, glow and progress bar).
 */
export function SplashScreen(): JSX.Element {
  return (
    <div className="boot-splash" role="status" aria-live="polite">
      <div className="boot-splash__glow" aria-hidden="true" />
      <img
        className="boot-splash__logo"
        src="/brand/logo.png"
        alt={APP_NAME}
        width={512}
        height={465}
        draggable={false}
      />
      <div className="boot-splash__bar" aria-hidden="true">
        <span />
      </div>
      <p className="boot-splash__text">Loading POS…</p>
    </div>
  );
}
