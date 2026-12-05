import { afterEach, describe, expect, it, vi } from 'vitest';

/** A minimal event target standing in for window / document. */
function target() {
  const handlers = new Map<string, Array<() => void>>();
  return {
    addEventListener: (type: string, fn: () => void) => handlers.set(type, [...(handlers.get(type) ?? []), fn]),
    fire: (type: string) => (handlers.get(type) ?? []).forEach((fn) => fn()),
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function setup() {
  vi.useFakeTimers();
  const win = target();
  const vv = target();
  const doc = { ...target(), visibilityState: 'visible', getElementById: () => null };
  vi.stubGlobal('window', Object.assign(win, { visualViewport: vv }));
  vi.stubGlobal('document', doc);
  vi.stubGlobal('screen', {});
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => setTimeout(fn, 16));
  const { onViewportChange } = await import('./viewport');
  const refit = vi.fn();
  onViewportChange(refit);
  return { win, vv, doc, refit };
}

describe('viewport hub refits the layout', () => {
  it('on entering and leaving full screen, now and once the bars have settled', async () => {
    const { doc, refit } = await setup();
    doc.fire('fullscreenchange');
    vi.advanceTimersByTime(20);
    expect(refit).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    // The late passes (100, 300, 700 ms) after the change.
    expect(refit).toHaveBeenCalledTimes(4);
    refit.mockClear();
    doc.fire('webkitfullscreenchange');
    vi.advanceTimersByTime(1000);
    expect(refit).toHaveBeenCalledTimes(4);
  });

  it('on resize, visualViewport resize and orientation change; several in a frame run once', async () => {
    const { win, vv, refit } = await setup();
    win.fire('resize');
    vv.fire('resize');
    vi.advanceTimersByTime(20);
    expect(refit).toHaveBeenCalledTimes(1);
    win.fire('orientationchange');
    vi.advanceTimersByTime(1000);
    expect(refit).toHaveBeenCalledTimes(5);
  });
});
