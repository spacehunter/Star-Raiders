import { describe, expect, it } from 'vitest';
import { dcLetterMarks, dcMarkRect, footerLines } from './GalacticChart';
import { GLYPH_ROWS } from '../render/font';

// Bend 9: colour-blind safe Damage Control letters (MANUAL_SPEC §7 colours stay as they are).
describe('DC letter marks', () => {
  it('underline for damaged, strike-through for destroyed, nothing for working', () => {
    expect(dcLetterMarks('ok', true)).toEqual({ underline: false, strike: false });
    expect(dcLetterMarks('damaged', true)).toEqual({ underline: true, strike: false });
    expect(dcLetterMarks('destroyed', true)).toEqual({ underline: false, strike: true });
  });

  it('only colours (the ROM look) with the setting off', () => {
    expect(dcLetterMarks('damaged', false)).toEqual({ underline: false, strike: false });
    expect(dcLetterMarks('destroyed', false)).toEqual({ underline: false, strike: false });
  });

  it('the underline sits below the glyph, the strike through its middle row, both a full cell wide', () => {
    expect(dcMarkRect('underline', 100, 50, 3)).toEqual([100, 50 + (GLYPH_ROWS + 1) * 3, 24, 3]);
    expect(dcMarkRect('strike', 100, 50, 3)).toEqual([100, 59, 24, 3]);
  });

  it('the footer text itself is unchanged (§8)', () => {
    expect(footerLines({ warpEnergy: 120, targets: 3, starDate: '45.00' })[1]).toBe('TARGETS:3  DC:PESCLR');
  });
});
