import { describe, expect, it } from 'vitest';
import { ROM_RGB } from './palette';
import { drawPanelText, ROM_OS_FONT, romGlyph } from './font';
import { backgroundColors, crosshairRects, FRAME_LINES, FRAME_SCANLINES, FRAME_W, frameRect, lineTextRects, PANEL_LINES, PANEL_ROW_TOPS, PANEL_SCANLINES, SAFE_MARGIN } from './Renderer';

// OVERHAUL_PLAN Phase 3/4 + Part 4 bends 2 and 4: 160 × 100 playfield and the ROM's 21-scanline
// panel band at a crisp whole-number scale inside a safe margin.
describe('frame scaling and letterboxing', () => {
  it('is a 160-wide frame of 221 scanlines (playfield 200 + panel band 21)', () => {
    expect(FRAME_W).toBe(160);
    expect(FRAME_SCANLINES).toBe(221);
    expect(FRAME_LINES).toBe(110.5);
    expect(PANEL_SCANLINES).toBe(21);
    expect(PANEL_LINES).toBe(10.5);
  });

  // R: DLSTFRAG L10417–10422: $8D GR7+DLI, $00 BLK1, $46 GR1 @ PANELTXT, $20 BLK3, $06 GR1, $00 BLK1.
  it('panel rows sit like the ROM display list: 1 blank, 8, 3 blank, 8, 1 blank scanlines', () => {
    expect(PANEL_ROW_TOPS).toEqual([1, 12]);
    expect(PANEL_ROW_TOPS[1] - (PANEL_ROW_TOPS[0] + 8)).toBe(3);
    expect(PANEL_SCANLINES - (PANEL_ROW_TOPS[1] + 8)).toBe(1);
  });

  it('panel glyphs are 8 scanlines tall, the same as the title line letters', () => {
    const rects: Array<[number, number, number, number]> = [];
    drawPanelText((x, y, w, h) => rects.push([x, y, w, h]), '8', 0, 0, 0.5);
    const top = Math.min(...rects.map((r) => r[1]));
    const bottom = Math.max(...rects.map((r) => r[1] + r[3]));
    expect(bottom - top).toBe(3.5); // rows 1–7 of the glyph (row 0 is blank): 7 scanlines
    expect(rects.every((r) => r[3] === 0.5)).toBe(true);
  });

  it('scales by a whole number, centred, keeping a 2% safe margin', () => {
    expect(SAFE_MARGIN).toBe(0.02);
    expect(frameRect(1024, 768)).toEqual({ x: 32, y: 52, w: 960, h: 663, k: 6 });
    expect(frameRect(1920, 1080)).toEqual({ x: 240, y: 42, w: 1440, h: 995, k: 9 });
    expect(frameRect(1280, 800)).toEqual({ x: 160, y: 68, w: 960, h: 663, k: 6 });
    for (const [w, h] of [[1920, 1080], [1024, 768], [2560, 1440], [800, 600], [1366, 768], [390, 844]]) {
      const r = frameRect(w, h);
      const m = Math.round(SAFE_MARGIN * Math.min(w, h));
      expect(Number.isInteger(r.k)).toBe(true);
      expect(r.w / r.h).toBeCloseTo(160 / 110.5, 2);
      expect(r.x).toBeGreaterThanOrEqual(m);
      expect(r.y).toBeGreaterThanOrEqual(m);
    }
  });
});

// MANUAL_SPEC §5.3, §17.6: front = plus with a gap, aft = two horizontal dashes.
describe('cross hairs', () => {
  it('front: col 80 rows 40–46 and 54–60, row 50 cols 62–76 and 84–98', () => {
    expect(crosshairRects('FRONT')).toEqual([
      [62, 50, 15, 1],
      [84, 50, 15, 1],
      [80, 40, 1, 7],
      [80, 54, 1, 7],
    ]);
  });
  it('aft: only the two horizontal bars', () => {
    expect(crosshairRects('AFT')).toEqual([
      [62, 50, 15, 1],
      [84, 50, 15, 1],
    ]);
  });
});

// MANUAL_SPEC §17.13; R: GAMELOOP step 16.
describe('background: shields tint and red-alert flash', () => {
  it('is black, or $A0 with the shields up', () => {
    expect(backgroundColors({ shields: false, redAlertLife: 0 })).toEqual({ bg: ROM_RGB.$00, pf2: ROM_RGB.$AF });
    expect(backgroundColors({ shields: true, redAlertLife: 0 }).bg).toBe(ROM_RGB.$A0);
  });
  it('red alert flashes $42 on bit 5 of the remaining life (every 32 loops)', () => {
    const lit = Array.from({ length: 255 }, (_, i) => backgroundColors({ shields: true, redAlertLife: 255 - i }).bg);
    expect(lit[0]).toBe(ROM_RGB.$42); // 255 has bit 5 set
    expect(lit.filter((c) => c === ROM_RGB.$42)).toHaveLength(128);
    expect(backgroundColors({ shields: false, redAlertLife: 0x40 }).bg).toBe(ROM_RGB.$00);
    expect(backgroundColors({ shields: false, redAlertLife: 0x40 }).pf2).toBe(ROM_RGB.$4F);
    expect(backgroundColors({ shields: false, redAlertLife: 0x20 }).pf2).toBe(ROM_RGB.$60);
  });
});

// MANUAL_SPEC §6, §17.2; R: CHARSET L2683 — the panel is drawn in the ROM's own characters.
describe('panel font', () => {
  it('has every character the panel prints, 8 × 8, byte-exact from the ROM', async () => {
    const { ROM_PANEL_FONT } = await import('./font');
    for (const ch of 'V:0123456789 KET+-θΦR∞C') expect(ROM_PANEL_FONT[ch], ch).toHaveLength(8);
    expect(ROM_PANEL_FONT['0']).toEqual([0x00, 0x7f, 0x47, 0x47, 0x47, 0x47, 0x47, 0x7f]);
    expect(ROM_PANEL_FONT['θ']).toEqual([0x00, 0x1c, 0x3e, 0x63, 0x5d, 0x63, 0x3e, 0x1c]);
  });
});

// MANUAL_SPEC §17.11, §18.1: the title line is an ANTIC GRAPHICS 1 row (R: DLSTFRAG L10440–10448):
// 20 characters of 8 colour clocks by 8 scanlines, the wide, low letters of the original, in the
// Atari OS ROM font (R: ROMCHARSET $E000).
describe('title line text', () => {
  it('uses the OS ROM glyphs byte for byte (checked against the 1979 title still)', () => {
    expect(romGlyph('S')).toEqual([0x00, 0x3c, 0x60, 0x3c, 0x06, 0x06, 0x3c, 0x00]);
    expect(romGlyph('E')).toEqual([0x00, 0x7e, 0x60, 0x7c, 0x60, 0x60, 0x7e, 0x00]);
    expect(romGlyph('R')).toEqual([0x00, 0x7c, 0x66, 0x66, 0x7c, 0x6c, 0x66, 0x00]);
    expect(romGlyph('1')).toEqual([0x00, 0x18, 0x38, 0x18, 0x18, 0x18, 0x7e, 0x00]);
    expect(ROM_OS_FONT).toHaveLength(64);
    expect(romGlyph('s')).toEqual(romGlyph('S'));
    expect(romGlyph('θ')).toEqual(romGlyph(' '));
  });

  it('draws each font pixel one clock wide and one scanline (half a row) tall', () => {
    const rects = lineTextRects('STAR RAIDERS', 8);
    expect(rects.length).toBeGreaterThan(0);
    for (const [, , w, h] of rects) {
      expect(w).toBe(1);
      expect(h).toBe(0.5);
    }
    const top = Math.min(...rects.map(([, y]) => y));
    const bottom = Math.max(...rects.map(([, y, , h]) => y + h));
    // Ink sits on scanlines 1–6 of the 8-scanline character row (OS font rows 0 and 7 are blank).
    expect(top).toBe(8.5);
    expect(bottom).toBe(11.5);
    expect(Math.max(...rects.map(([x, , w]) => x + w))).toBeLessThanOrEqual(12 * 8);
  });

  it('cuts the line at 20 characters', () => {
    const rects = lineTextRects('X'.repeat(30), 1);
    expect(Math.max(...rects.map(([x, , w]) => x + w))).toBeLessThanOrEqual(160);
  });
});
