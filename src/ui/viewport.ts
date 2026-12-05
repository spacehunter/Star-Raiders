/**
 * One place that tells every overlay the screen changed shape (rotation, browser bars, split view).
 *
 * `window` resize alone is not enough: an iPad home-screen web app can fire it before the new
 * size reaches the layout, or not at all, so overlays laid out once at the old size end up off
 * screen. This listens to resize, orientationchange, visualViewport resize and a ResizeObserver
 * on the game container (which fires only once the container really has its new size), plus
 * entering and leaving full screen, and runs
 * the subscribers once per animation frame, plus a few late passes after a rotation, when iOS
 * settles its sizes.
 */
import { FULLSCREEN_EVENTS } from './fullscreen';

type Listener = () => void;

const listeners = new Set<Listener>();
let installed = false;
let queued = false;
let observer: ResizeObserver | null = null;
let lastSize = '';

/** Late passes after a rotation (ms): iOS standalone reports the final size this late. */
const SETTLE_PASSES = [100, 300, 700];

function run(): void {
  queued = false;
  for (const fn of [...listeners]) fn();
}

/** Run every subscriber on the next animation frame (several triggers in a frame run them once). */
export function notifyViewportChange(): void {
  if (queued) return;
  queued = true;
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
  else setTimeout(run, 0);
}

function onOrientation(): void {
  notifyViewportChange();
  for (const ms of SETTLE_PASSES) setTimeout(notifyViewportChange, ms);
}

function install(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('resize', notifyViewportChange);
  window.addEventListener('orientationchange', onOrientation);
  window.visualViewport?.addEventListener('resize', notifyViewportChange);
  screen.orientation?.addEventListener?.('change', onOrientation);
  // Entering or leaving full screen (the button, START, Android's back gesture, Esc) changes the
  // game area at once and again when the bars finish sliding away: refit now and after.
  for (const type of FULLSCREEN_EVENTS) document.addEventListener(type, onOrientation);
  // The page coming back (app switcher, unlock) may come back rotated.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') onOrientation();
  });
  if (typeof ResizeObserver === 'function') {
    observer = new ResizeObserver(() => {
      const c = document.getElementById('game-container');
      const size = c ? `${c.clientWidth}x${c.clientHeight}` : '';
      if (size === lastSize) return;
      lastSize = size;
      notifyViewportChange();
    });
    const c = document.getElementById('game-container');
    if (c) observer.observe(c);
  }
}

/** Call `fn` whenever the game area may have changed size. Returns the unsubscribe function. */
export function onViewportChange(fn: Listener): () => void {
  install();
  listeners.add(fn);
  return () => listeners.delete(fn);
}
