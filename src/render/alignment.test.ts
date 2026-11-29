import { describe, expect, it } from 'vitest';
import { crosshairRects, attackComputerPixels } from './Renderer';
import { placeSprite, SHAPE } from './sprites';
import { blipColumn, blipRow, ATTACK_COMPUTER_LINES } from '../sim/attackComputer';
import { MARKER_CENTER_COL, MARKER_CENTER_ROW, MARKER_START_Y, MARKER_Z_HI, markerPm } from '../sim/hyperwarp';

/**
 * MANUAL_SPEC §9, §11, §17.5, §17.6: in hyperwarp the target marker sits between the cross hairs
 * and the Attack Computer Display's blip on the display's centre line, as on the ROM (measured
 * frame by frame in atari800). Coordinates are playfield columns and scanlines (2 per row).
 */

/** Centre of a set of lit pixels given as [col, scanline] (the middle of the bounding box). */
function centre(px: Array<[number, number]>): [number, number] {
  const cols = px.map((p) => p[0]);
  const lines = px.map((p) => p[1]);
  return [(Math.min(...cols) + Math.max(...cols) + 1) / 2, (Math.min(...lines) + Math.max(...lines) + 1) / 2];
}

function crosshairPixels(): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const [c, r, w, h] of crosshairRects('FRONT')) {
    for (let x = 0; x < w; x++) for (let y = 0; y < 2 * h; y++) out.push([c + x, 2 * r + y]);
  }
  return out;
}

function markerPixels(x: number, y: number): Array<[number, number]> {
  const s = placeSprite(SHAPE.HYPERWARP_MARKER, x, y, MARKER_Z_HI << 8, 'FRONT')!;
  const out: Array<[number, number]> = [];
  s.rows.forEach((bits, i) => {
    for (let b = 0; b < 8; b++) if (bits & (0x80 >> b)) out.push([s.col + b, s.line + i]);
  });
  return out;
}

describe('hyperwarp: cross hairs, marker and Attack Computer Display line up (§9, §11, §17.5, §17.6)', () => {
  it('the front cross hairs are centred on column 80, row 50 (scanlines 100–101)', () => {
    expect(centre(crosshairPixels())).toEqual([80.5, 101]);
  });

  it("the marker's centre at its start (x 0, y +256 KM) is the cross-hair centre", () => {
    const m = markerPixels(0, MARKER_START_Y);
    expect(centre(m)).toEqual(centre(crosshairPixels()));
    // ROM (atari800): marker scanlines 95–106, its gap rows are the cross hair's 100–101,
    // its vertical bars either side of column 80.
    expect(Math.min(...m.map((p) => p[1]))).toBe(95);
    expect(m.some((p) => p[1] === 100 || p[1] === 101)).toBe(false);
    expect(m.some((p) => p[0] === 80)).toBe(false);
    // And that is the marker position the landing treats as centred (no steering offset).
    expect(markerPm({ x: 0, y: MARKER_START_Y, z: MARKER_Z_HI << 8 }, { col: 0, row: 0 })).toEqual({
      col: MARKER_CENTER_COL,
      row: MARKER_CENTER_ROW,
    });
  });

  it('below the axis the marker starts on scanline 2·row as in the ROM (y −256 KM → scanline 100)', () => {
    expect(Math.min(...markerPixels(0, -256).map((p) => p[1]))).toBe(100);
  });

  it("the Attack Computer's blip for the centred marker sits on the display's centre column", () => {
    const pixels = attackComputerPixels({ blipCol: blipColumn(0), blipRow: blipRow(MARKER_START_Y), blipRows: 5, marks: 0 });
    const blip = pixels.filter(([, , reg]) => reg !== 1).map(([c, r]) => [c, 2 * r] as [number, number]);
    const frame = ATTACK_COMPUTER_LINES.flatMap((l) =>
      Array.from({ length: l.length }, (_, i) => (l.down ? [l.col, 2 * (l.row + i)] : [l.col + i, 2 * l.row]) as [number, number]),
    );
    const displayCol = centre(frame)[0];
    expect(displayCol).toBe(134); // outer box cols 119–148
    // The blip (cols 131–136) is centred in the display, like the marker between the cross hairs.
    expect(centre(blip)[0]).toBe(134);
    // ROM: the marker 256 KM above the axis puts the blip on the inner box's top line (rows 75–79).
    expect(Math.min(...blip.map((p) => p[1])) / 2).toBe(75);
  });
});
