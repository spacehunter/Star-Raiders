import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  enterFullscreen,
  exitFullscreen,
  fullscreenSupported,
  isFullscreen,
  onFullscreenChange,
  setFullscreenDoc,
  shouldAutoFullscreen,
  toggleFullscreen,
  type FullscreenDoc,
} from './fullscreen';
import { fullscreenButtonFace, ENTER_GLYPH, EXIT_GLYPH } from './FullscreenButton';

/** A document whose Fullscreen API behaves like Chrome's: the change event fires after the call. */
function fakeDoc(opts: { enabled?: boolean; refuse?: boolean; webkit?: boolean } = {}) {
  const handlers = new Map<string, Array<() => void>>();
  const root = {} as Element;
  const fire = (type: string) => (handlers.get(type) ?? []).forEach((fn) => fn());
  const requests: Array<FullscreenOptions | undefined> = [];
  const d: FullscreenDoc = {
    fullscreenElement: null,
    documentElement: {},
    addEventListener: (type, fn) => handlers.set(type, [...(handlers.get(type) ?? []), fn]),
  };
  const event = opts.webkit ? 'webkitfullscreenchange' : 'fullscreenchange';
  const setEl = (el: Element | null) => {
    if (opts.webkit) d.webkitFullscreenElement = el;
    else d.fullscreenElement = el;
  };
  if (opts.webkit) {
    d.webkitFullscreenEnabled = opts.enabled ?? true;
    d.documentElement.webkitRequestFullscreen = () => {
      requests.push(undefined);
      setEl(root);
      fire(event);
    };
    d.webkitExitFullscreen = () => {
      setEl(null);
      fire(event);
    };
  } else {
    d.fullscreenEnabled = opts.enabled ?? true;
    d.documentElement.requestFullscreen = async (o) => {
      requests.push(o);
      if (opts.refuse) throw new TypeError('Permissions check failed');
      setEl(root);
      fire(event);
    };
    d.exitFullscreen = async () => {
      setEl(null);
      fire(event);
    };
  }
  /** The user leaves full screen without the game (Android's back gesture, Esc). */
  const systemExit = () => {
    setEl(null);
    fire(event);
  };
  return { d, requests, systemExit };
}

afterEach(() => setFullscreenDoc(null));

describe('full screen toggle', () => {
  it('enters with the navigation bar hidden, leaves, and enters again', async () => {
    const { d, requests } = fakeDoc();
    setFullscreenDoc(d);
    const seen: boolean[] = [];
    onFullscreenChange((on) => seen.push(on));
    expect(fullscreenSupported()).toBe(true);
    expect(isFullscreen()).toBe(false);
    await toggleFullscreen();
    expect(isFullscreen()).toBe(true);
    expect(requests).toEqual([{ navigationUI: 'hide' }]);
    await toggleFullscreen();
    expect(isFullscreen()).toBe(false);
    await toggleFullscreen();
    expect(isFullscreen()).toBe(true);
    expect(seen).toEqual([true, false, true]);
  });

  it('follows a system exit (back gesture) and can re-enter', async () => {
    const { d, systemExit } = fakeDoc();
    setFullscreenDoc(d);
    const seen: boolean[] = [];
    onFullscreenChange((on) => seen.push(on));
    await enterFullscreen();
    systemExit();
    expect(isFullscreen()).toBe(false);
    expect(await enterFullscreen()).toBe(true);
    expect(isFullscreen()).toBe(true);
    expect(seen).toEqual([true, false, true]);
  });

  it('uses the WebKit-prefixed API where that is all there is', async () => {
    const { d } = fakeDoc({ webkit: true });
    setFullscreenDoc(d);
    expect(fullscreenSupported()).toBe(true);
    await toggleFullscreen();
    expect(isFullscreen()).toBe(true);
    await exitFullscreen();
    expect(isFullscreen()).toBe(false);
  });

  it('a refused request leaves the state off and does not throw', async () => {
    const { d } = fakeDoc({ refuse: true });
    setFullscreenDoc(d);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await enterFullscreen()).toBe(false);
    expect(isFullscreen()).toBe(false);
  });

  it('is not offered where the browser has no full screen (iPhone Safari)', async () => {
    setFullscreenDoc(fakeDoc({ enabled: false }).d);
    expect(fullscreenSupported()).toBe(false);
    expect(await enterFullscreen()).toBe(false);
    expect(shouldAutoFullscreen(true)).toBe(false);
    setFullscreenDoc(null);
    expect(fullscreenSupported()).toBe(false);
  });

  it('START goes full screen by itself only on touch screens, and only when not already', async () => {
    const { d } = fakeDoc();
    setFullscreenDoc(d);
    expect(shouldAutoFullscreen(true)).toBe(true);
    expect(shouldAutoFullscreen(false)).toBe(false);
    await enterFullscreen();
    expect(shouldAutoFullscreen(true)).toBe(false);
  });

  it('the button shows outward corners to enter and inward corners to leave', () => {
    expect(fullscreenButtonFace(false)).toEqual({ glyph: ENTER_GLYPH, label: 'FULL SCREEN' });
    expect(fullscreenButtonFace(true)).toEqual({ glyph: EXIT_GLYPH, label: 'EXIT FULL SCREEN' });
    for (const g of [ENTER_GLYPH, EXIT_GLYPH]) {
      expect(g).toHaveLength(8);
      for (const row of g) expect(row).toMatch(/^[#.]{8}$/);
    }
  });
});
