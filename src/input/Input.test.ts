import { describe, expect, it } from 'vitest';
import { actionForKey, Input, keyAction, keyCodeOf, stickDirForKey } from './Input';

// MANUAL_SPEC §4, §5; Part 4 bend 1.
describe('key map', () => {
  const classic = { wasd: false };
  const wasd = { wasd: true };

  it('arrows and keypad are always the stick; Space fires', () => {
    expect(stickDirForKey('ArrowLeft', classic)).toBe('left');
    expect(stickDirForKey('ArrowUp', classic)).toBe('forward');
    expect(stickDirForKey('Numpad2', classic)).toBe('back');
    expect(actionForKey('Space', classic)).toBe('FIRE');
  });

  it('keeps the manual keys: A aft, S shields, F, G, L, H, C, T, M, P and 0–9', () => {
    expect(actionForKey('KeyA', classic)).toBe('AFT');
    expect(actionForKey('KeyS', classic)).toBe('SHIELDS');
    expect(actionForKey('KeyF', classic)).toBe('FRONT');
    expect(actionForKey('KeyG', classic)).toBe('CHART');
    expect(actionForKey('KeyL', classic)).toBe('LRS');
    expect(actionForKey('KeyH', classic)).toBe('HYPERWARP');
    expect(actionForKey('KeyC', classic)).toBe('COMPUTER');
    expect(actionForKey('KeyT', classic)).toBe('TRACKING');
    expect(actionForKey('KeyM', classic)).toBe('MANUAL_TARGET');
    expect(actionForKey('KeyP', classic)).toBe('PAUSE');
    expect(actionForKey('Digit6', classic)).toBe('SPEED_6');
    expect(actionForKey('Numpad9', classic)).toBe('SPEED_9');
    expect(stickDirForKey('KeyW', classic)).toBeNull();
  });

  it('with WASD on, W/A/S/D steer and Aft/Shields move to R/Q', () => {
    expect(stickDirForKey('KeyA', wasd)).toBe('left');
    expect(stickDirForKey('KeyD', wasd)).toBe('right');
    expect(stickDirForKey('KeyW', wasd)).toBe('forward');
    expect(stickDirForKey('KeyS', wasd)).toBe('back');
    expect(actionForKey('KeyR', wasd)).toBe('AFT');
    expect(actionForKey('KeyQ', wasd)).toBe('SHIELDS');
    expect(actionForKey('KeyR', classic)).toBeNull();
  });
});

// MANUAL_SPEC §5.11, §17.11; Part 4 bend 7.
describe('pause, abort and unknown keys', () => {
  const classic = { wasd: false };
  const wasd = { wasd: true };

  it('P and Esc pause; X is the pause menu abort', () => {
    expect(keyAction('KeyP', 'p', classic)).toBe('PAUSE');
    expect(keyAction('Escape', 'Escape', classic)).toBe('PAUSE');
    expect(keyAction('KeyX', 'x', classic)).toBe('ABORT');
  });

  it('character keys the game does not use are UNKNOWN (WHATS WRONG?)', () => {
    for (const [code, key] of [['KeyZ', 'z'], ['KeyB', 'b'], ['KeyQ', 'q'], ['Slash', '/'], ['Comma', ','], ['KeyR', 'r']]) {
      expect(keyAction(code, key, classic)).toBe('UNKNOWN');
    }
  });

  it('known keys keep their action; console, modifier and function keys are not UNKNOWN', () => {
    expect(keyAction('KeyS', 's', classic)).toBe('SHIELDS');
    expect(keyAction('Digit7', '7', classic)).toBe('SPEED_7');
    expect(keyAction('Space', ' ', classic)).toBe('FIRE');
    for (const code of ['Tab', 'Enter', 'ShiftLeft', 'ControlLeft', 'AltLeft', 'MetaLeft', 'CapsLock', 'F5', 'ArrowUp']) {
      expect(keyAction(code, code, classic)).toBe(code === 'ArrowUp' ? 'STICK_FORWARD' : null);
    }
  });

  it('with WASD on, R and Q are views/shields and W/A/S/D steer (never UNKNOWN)', () => {
    expect(keyAction('KeyR', 'r', wasd)).toBe('AFT');
    expect(keyAction('KeyQ', 'q', wasd)).toBe('SHIELDS');
    expect(keyAction('KeyW', 'w', wasd)).toBe('STICK_FORWARD');
  });
});

// Phase 13: adb `input text` and some Android soft keyboards send key events with no `code`.
describe('e.key fallback when e.code is empty', () => {
  it('uses e.code when the browser gives one', () => {
    expect(keyCodeOf({ code: 'KeyA', key: 'q' })).toBe('KeyA');
  });

  it('rebuilds letters, digits, Space and named keys from e.key', () => {
    expect(keyCodeOf({ code: '', key: 'h' })).toBe('KeyH');
    expect(keyCodeOf({ code: '', key: 'G' })).toBe('KeyG');
    expect(keyCodeOf({ code: '', key: '7' })).toBe('Digit7');
    expect(keyCodeOf({ code: '', key: ' ' })).toBe('Space');
    expect(keyCodeOf({ code: '', key: 'Escape' })).toBe('Escape');
    expect(keyCodeOf({ code: '', key: 'Enter' })).toBe('Enter');
    expect(keyCodeOf({ code: '', key: 'Tab' })).toBe('Tab');
    expect(keyCodeOf({ code: '', key: 'ArrowLeft' })).toBe('ArrowLeft');
    expect(keyCodeOf({ code: '', key: '-' })).toBe('Minus');
    expect(keyCodeOf({ key: '=' })).toBe('Equal');
    expect(keyCodeOf({ code: '', key: 'Unidentified' })).toBe('');
  });

  it('so the game actions work from e.key alone', () => {
    const s = { wasd: false };
    expect(actionForKey(keyCodeOf({ code: '', key: 'h' }), s)).toBe('HYPERWARP');
    expect(actionForKey(keyCodeOf({ code: '', key: '0' }), s)).toBe('SPEED_0');
    expect(actionForKey(keyCodeOf({ code: '', key: ' ' }), s)).toBe('FIRE');
    expect(stickDirForKey(keyCodeOf({ code: '', key: 'ArrowUp' }), s)).toBe('forward');
  });

  it('the Input class reads e.key when e.code is empty', () => {
    const surface = { addEventListener() {}, removeEventListener() {} } as unknown as HTMLElement;
    const handlers: Record<string, (e: unknown) => void> = {};
    const g = globalThis as unknown as { window: unknown; document: unknown };
    const saved = { window: g.window, document: g.document };
    g.window = { addEventListener: (t: string, fn: (e: unknown) => void) => (handlers[t] = fn), removeEventListener() {} };
    g.document = { addEventListener() {}, removeEventListener() {} };
    try {
      const input = new Input(surface);
      const ev = (key: string) => ({ code: '', key, repeat: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault() {} });
      handlers.keydown(ev('g'));
      handlers.keydown(ev('ArrowRight'));
      expect(input.drain()).toEqual(['CHART', 'STICK_RIGHT']);
      expect(input.readStick()).toEqual({ x: 1, y: 0 });
      handlers.keyup(ev('ArrowRight'));
      expect(input.readStick()).toEqual({ x: 0, y: 0 });
    } finally {
      g.window = saved.window;
      g.document = saved.document;
    }
  });
});

// Bend 1: the on-screen stick is a level like a held key, and queues a new direction once.
describe('touch stick in Input', () => {
  it('reads as the stick and queues STICK_* on a new direction only', () => {
    const surface = { addEventListener() {}, removeEventListener() {} } as unknown as HTMLElement;
    const g = globalThis as unknown as { window: unknown; document: unknown };
    const saved = { window: g.window, document: g.document };
    g.window = { addEventListener() {}, removeEventListener() {} };
    g.document = { addEventListener() {}, removeEventListener() {} };
    try {
      const input = new Input(surface);
      input.setTouchStick({ x: -1, y: -1 });
      input.setTouchStick({ x: -1, y: -1 });
      expect(input.drain()).toEqual(['STICK_LEFT', 'STICK_FORWARD']);
      expect(input.readStick()).toEqual({ x: -1, y: -1 });
      input.setTouchStick({ x: 0, y: 0 });
      expect(input.drain()).toEqual([]);
      expect(input.readStick()).toEqual({ x: 0, y: 0 });
    } finally {
      g.window = saved.window;
      g.document = saved.document;
    }
  });
});
