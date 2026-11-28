/**
 * PWA install and offline play (OVERHAUL_PLAN Phase 13). The service worker (public/sw.js, its
 * precache list filled in at build time by vite.config.ts) caches the whole game on first visit.
 * Only production builds register it, so the dev server always serves fresh code.
 */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch((err) => {
      console.warn('Service worker not registered:', err);
    });
  });
}
