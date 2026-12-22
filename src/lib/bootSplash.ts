/**
 * Removes the static splash screen rendered by index.html once the app is
 * ready (auth resolved, or a safety timeout). Kept dependency-free so both
 * main.tsx and AuthProvider can call it.
 */
const SPLASH_ID = 'boot-splash';
const HIDE_CLASS = 'boot-splash--hidden';
const REMOVE_DELAY_MS = 450;

let dismissed = false;

export function dismissBootSplash(): void {
  if (dismissed || typeof document === 'undefined') return;
  dismissed = true;

  const splash = document.getElementById(SPLASH_ID);
  if (!splash) return;

  splash.classList.add(HIDE_CLASS);
  window.setTimeout(() => splash.remove(), REMOVE_DELAY_MS);
}
