import { describe, expect, it } from 'vitest';
import { SETTING_ROWS } from './SettingsPanel';
import { DEFAULT_SETTINGS, type Settings } from '../core/settings';

// Phase 13: every setting in one panel, each once (palette/CRT, stars, mouse, WASD, volume, …).
describe('settings panel rows', () => {
  it('has each setting once', () => {
    const ids = SETTING_ROWS.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(['crt', 'stars', 'mouse', 'wasd', 'sound', 'volume', 'touch', 'hints', 'slow', 'dcmarks']);
  });

  it('each tap flips or cycles its setting and back', () => {
    const s: Settings = { ...DEFAULT_SETTINGS };
    for (const row of SETTING_ROWS) {
      if (row.stepper) continue;
      const before = row.value(s);
      let t: Settings = { ...s, ...row.next(s) };
      expect(row.value(t), row.id).not.toBe(before);
      for (let i = 0; i < 3 && row.value(t) !== before; i++) t = { ...t, ...row.next(t) };
      expect(row.value(t), row.id).toBe(before);
    }
  });

  it('volume steps within 0–10 and unmutes', () => {
    const vol = SETTING_ROWS.find((r) => r.id === 'volume')!;
    expect(vol.stepper!.up({ ...DEFAULT_SETTINGS, volume: 10, muted: true })).toEqual({ volume: 10, muted: false });
    expect(vol.stepper!.down({ ...DEFAULT_SETTINGS, volume: 0 })).toEqual({ volume: 0, muted: false });
  });
});
