import { describe, expect, it } from 'vitest';
import { HINT_COLUMNS, noviceHint, PHRASE_HINTS, VIEW_HINT_LOOPS, type HintContext } from './tutorial';
import { MSG } from '../rules/messages';
import { glyph } from '../render/font';

const base: HintContext = { title: '', view: 'FRONT', warps: 0, dockings: 0, starbaseHere: false, zylonsHere: 0, aftLoops: 0, lrsLoops: 0 };

// Part 4 bend 5.
describe('NOVICE subtitle', () => {
  it('explains the ROM messages, whatever spacing the phrase carries', () => {
    expect(noviceHint({ ...base, title: `  ${MSG.RED_ALERT}  ` })[0]).toBe('ZYLON SHIPS ARE IN THIS SECTOR');
    expect(noviceHint({ ...base, title: MSG.ORBIT_ESTABLISHED })).toEqual(['DOCKING! TOUCH NOTHING BUT G', 'UNTIL TRANSFER COMPLETE']);
    expect(noviceHint({ ...base, title: MSG.HYPERWARP_ENGAGED })[0]).toContain('BY ITSELF'); // §15: automatic on NOVICE
  });

  it('says the NOVICE hyperwarp is automatic while it runs (§9, §15)', () => {
    expect(noviceHint({ ...base, warping: true })[0]).toBe('NOVICE: THE SHIP WARPS BY ITSELF');
  });

  it('guides the first hyperwarp until one is done', () => {
    expect(noviceHint(base)[0]).toBe('G OPENS THE GALACTIC CHART');
    expect(noviceHint({ ...base, view: 'CHART' })[0]).toBe('MOVE THE DOT TO A ZYLON SECTOR');
    expect(noviceHint({ ...base, warps: 1 })).toEqual([]);
    expect(noviceHint({ ...base, view: 'CHART', warps: 1 })).toEqual([]);
    expect(noviceHint({ ...base, zylonsHere: 2 })).toEqual([]);
  });

  it('explains docking at a starbase until the first transfer', () => {
    expect(noviceHint({ ...base, warps: 1, starbaseHere: true })[1]).toContain('SPEED 0');
    expect(noviceHint({ ...base, warps: 1, starbaseHere: true, dockings: 1 })).toEqual([]);
  });

  it('explains the reversed stick aft and the scan, for a while', () => {
    expect(noviceHint({ ...base, view: 'AFT' })[0]).toContain('REVERSED');
    expect(noviceHint({ ...base, view: 'AFT', aftLoops: VIEW_HINT_LOOPS })).toEqual([]);
    expect(noviceHint({ ...base, view: 'LRS', lrsLoops: VIEW_HINT_LOOPS })).toEqual([]);
  });

  it('every line fits and uses only characters the overlay font has', () => {
    const contexts: HintContext[] = [
      base,
      { ...base, view: 'CHART' },
      { ...base, view: 'AFT' },
      { ...base, view: 'LRS' },
      { ...base, warps: 1, starbaseHere: true },
    ];
    for (const lines of [...Object.values(PHRASE_HINTS), ...contexts.map(noviceHint)]) {
      for (const l of lines) {
        expect(l.length, l).toBeLessThanOrEqual(HINT_COLUMNS);
        for (const ch of l) expect(glyph(ch).some((b) => b) || ch === ' ', `${ch} in ${l}`).toBe(true);
      }
    }
  });
});
