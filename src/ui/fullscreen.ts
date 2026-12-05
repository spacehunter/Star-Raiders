/**
 * Full screen (a modern bend; the original filled the TV by itself). A phone browser shows its
 * URL bar and the system bars around the game; the Fullscreen API hides them all.
 *
 * - `toggleFullscreen()` / `enterFullscreen()` must run inside a user gesture (a tap or a key).
 * - The whole page goes full screen (not the canvas), so every overlay and the touch controls come
 *   along. `navigationUI: 'hide'` asks Android Chrome to hide its navigation bar too.
 * - The orientation is never locked: every orientation works, landscape is only preferred.
 * - Leaving full screen (Android's back gesture, Esc on a desktop, the button) and coming back
 *   both fire `fullscreenchange`; the viewport hub (viewport.ts) relays it so the layout refits.
 *
 * The document is injectable so tests can drive the state without a browser.
 */

/** The parts of `document` this module uses (standard and WebKit-prefixed). */
export interface FullscreenDoc {
  fullscreenEnabled?: boolean;
  webkitFullscreenEnabled?: boolean;
  fullscreenElement?: Element | null;
  webkitFullscreenElement?: Element | null;
  documentElement: {
    requestFullscreen?: (opts?: FullscreenOptions) => Promise<void>;
    webkitRequestFullscreen?: () => void;
  };
  exitFullscreen?: () => Promise<void>;
  webkitExitFullscreen?: () => void;
  addEventListener(type: string, fn: () => void): void;
}

/** The fullscreen events the hub and the buttons listen to. */
export const FULLSCREEN_EVENTS = ['fullscreenchange', 'webkitfullscreenchange'] as const;

type Listener = (on: boolean) => void;

let doc: FullscreenDoc | null = typeof document === 'undefined' ? null : (document as unknown as FullscreenDoc);
const listeners = new Set<Listener>();
let wired: FullscreenDoc | null = null;

function wire(): void {
  if (!doc || wired === doc) return;
  wired = doc;
  const d = doc;
  for (const type of FULLSCREEN_EVENTS) {
    d.addEventListener(type, () => {
      if (d !== doc) return;
      const on = isFullscreen();
      for (const fn of [...listeners]) fn(on);
    });
  }
}

/** Tests: use a fake document (null: none at all). */
export function setFullscreenDoc(d: FullscreenDoc | null): void {
  doc = d;
  wired = null;
  listeners.clear();
}

/** The browser can put the page in full screen (false on iPhone Safari, for one). */
export function fullscreenSupported(): boolean {
  if (!doc) return false;
  const el = doc.documentElement;
  const api = typeof el.requestFullscreen === 'function' || typeof el.webkitRequestFullscreen === 'function';
  return api && (doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled ?? false) === true;
}

/** The page is in full screen now. */
export function isFullscreen(): boolean {
  if (!doc) return false;
  return Boolean(doc.fullscreenElement ?? doc.webkitFullscreenElement);
}

/**
 * Launched from the home screen as an app that already fills the screen: the installed Android
 * web app (manifest display "fullscreen") or the iPad home-screen app. There are no browser bars
 * to hide, so the full-screen button stays out of the way. (An Android install that fell back to
 * "standalone" keeps its system bars, so there the button still shows.)
 */
export function launchedFullscreenApp(): boolean {
  if (typeof window === 'undefined') return false;
  if ((navigator as Navigator & { standalone?: boolean }).standalone === true) return true;
  // Chrome also reports display-mode fullscreen while the Fullscreen API is on: that is not an app.
  return typeof matchMedia === 'function' && matchMedia('(display-mode: fullscreen)').matches && !isFullscreen();
}

/** Whether to offer the full-screen toggle at all. */
export function fullscreenOffered(): boolean {
  return fullscreenSupported() && !launchedFullscreenApp();
}

/** Enter full screen (inside a user gesture). Resolves false when the browser refused. */
export async function enterFullscreen(): Promise<boolean> {
  if (!doc || !fullscreenSupported()) return false;
  if (isFullscreen()) return true;
  const el = doc.documentElement;
  try {
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
    else el.webkitRequestFullscreen?.();
    return true;
  } catch (err) {
    console.warn('Full screen refused:', err);
    return false;
  }
}

/** Leave full screen. */
export async function exitFullscreen(): Promise<void> {
  if (!doc || !isFullscreen()) return;
  try {
    if (doc.exitFullscreen) await doc.exitFullscreen();
    else doc.webkitExitFullscreen?.();
  } catch (err) {
    console.warn('Could not leave full screen:', err);
  }
}

/** The toggle the buttons and the settings row use (inside a user gesture). */
export function toggleFullscreen(): Promise<unknown> {
  return isFullscreen() ? exitFullscreen() : enterFullscreen();
}

/** Call `fn(on)` whenever the page enters or leaves full screen. Returns the unsubscribe function. */
export function onFullscreenChange(fn: Listener): () => void {
  wire();
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * START enters full screen by itself on touch screens (phones and tablets in a browser tab),
 * where the browser bars cost the most room. Not on a desktop (a key press going full screen
 * would surprise), and not in a home-screen app, which has no bars to hide.
 */
export function shouldAutoFullscreen(touch: boolean): boolean {
  return touch && fullscreenOffered() && !isFullscreen();
}
