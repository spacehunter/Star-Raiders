/**
 * The Galactic Chart's hyperwarp destination cursor (MANUAL_SPEC §4, §8, §17.5;
 * R: SELECTWARP L7534, GAMELOOP step 15 L3670, step 6 L3272).
 *
 * Movement (R: SELECTWARP): every other game loop the stick's direction (−1, 0, +1) is added to
 * WARPARRVCOLUMN and WARPARRVROW, each kept to 0..127 with AND $7F, so the cursor wraps round the
 * chart's edges. One sector is 8 PM columns wide and 16 PM rows high, so a held stick moves the
 * cursor 1 PM pixel per 2 loops: 30 PM pixels a second, 3.75 sectors a second across and 1.875
 * sectors a second up or down. The position inside the sector is kept: it is where the jump lands
 * and part of the WARP ENERGY (§12.3 "null points", §17.5).
 *
 * Bend (Joe, Nov 28 2026): the remake moves the cursor twice as fast as the ROM, 1 PM pixel every
 * loop: 60 PM pixels a second, 7.5 sectors a second across and 3.75 up or down. It still moves a
 * pixel at a time, so the place inside a sector can be picked exactly.
 *
 * Bend (touch and analogue sticks): a stick pushed part of the way moves the cursor at that
 * fraction of the full rate, so a slight push creeps a pixel at a time. A full push, a held key or
 * a D-pad is the full rate.
 *
 * Look (R: GAMELOOP steps 15 and 6): both markers are PLAYERs drawn with the LRS-blip shape cell,
 * two rows of `...##...` (2 PM columns × 2 single-line rows). Each loop the shape bytes are ANDed
 * with RANDOM (the photon torpedo's sparkle: PLAYER3..4 are torpedo-type), so the 2 × 2 dot
 * scrambles every loop. Each loop also stores a fresh RANDOM colour for both:
 *   - the departure marker (PLAYER3, our position) shows it: any hue and luminance, every loop;
 *   - the arrival marker (PLAYER4, the cursor) is the fifth player, coloured by COLPF3, which the
 *     display list interrupt sets to PF3COLORDLI $5E (light pink) on the chart rows, so on screen
 *     the cursor is always light pink. Verified frame by frame on the ROM in atari800.
 */
import type { ChartPoint } from './hyperwarp';

/** R: SELECTWARP — the markers move only when COUNT8 bit 0 is clear: one PM pixel per 2 loops. */
export const CHART_CURSOR_ROM_UNITS_PER_LOOP = 0.5;
/** Bend: the cursor moves at twice the ROM rate (Joe found the ROM rate too slow). */
export const CHART_CURSOR_SPEEDUP = 2;
/** PM pixels the cursor moves per loop at a full push: 1, one pixel every loop. */
export const CHART_CURSOR_UNITS_PER_LOOP = CHART_CURSOR_ROM_UNITS_PER_LOOP * CHART_CURSOR_SPEEDUP;
/** R: AND #$7F — chart positions wrap at 128 PM pixels. */
export const CHART_PM_SIZE = 128;

/** A stick for the chart: each axis −1..+1 (fractions from touch and analogue sticks). */
export interface ChartStick {
  x: number;
  y: number;
}

/** The cursor's position plus the part of a PM pixel banked from partial pushes. */
export class ChartCursorMover {
  private accX = 0;
  private accY = 0;

  /** Forget banked movement (on entering the chart, or when the cursor is placed directly). */
  reset(): void {
    this.accX = 0;
    this.accY = 0;
  }

  /** One game loop: the new cursor point for this stick. */
  step(p: ChartPoint, stick: ChartStick): ChartPoint {
    const sx = clampAxis(stick.x);
    const sy = clampAxis(stick.y);
    // A centred axis drops what was banked, as the ROM's stick delta would be 0.
    this.accX = sx === 0 ? 0 : this.accX + sx * CHART_CURSOR_UNITS_PER_LOOP;
    this.accY = sy === 0 ? 0 : this.accY + sy * CHART_CURSOR_UNITS_PER_LOOP;
    const dx = Math.trunc(this.accX + 1e-9 * Math.sign(this.accX));
    const dy = Math.trunc(this.accY + 1e-9 * Math.sign(this.accY));
    this.accX -= dx;
    this.accY -= dy;
    if (dx === 0 && dy === 0) return p;
    return { col: (p.col + dx) & 0x7f, row: (p.row + dy) & 0x7f };
  }
}

function clampAxis(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(-1, Math.min(1, v));
}

/** R: PLSHAPOFFTAB/HEIGHTTAB shape cell 6 at PLSHAP1TAB $75..$76: two rows of `...##...`. */
export const MARKER_SHAPE_ROWS = [0b00011000, 0b00011000] as const;

/** R: PF3COLORDLI — the colour COLPF3 has on the chart rows, so the arrival marker's colour. */
export const ARRIVAL_MARKER_COLOR = 0x5e;

/**
 * One loop's look of a marker: the shape bytes ANDed with RANDOM (R: GAMELOOP step 6, torpedo
 * shape type) and a RANDOM colour byte (step 15), unless the marker's colour is fixed (the arrival
 * marker, `fixedColor` $5E). `pixels` lists the lit [column, row] cells of the 2 × 2 dot
 * (column 0..1 left to right, row 0..1 top to bottom).
 */
export function markerLook(randomByte: () => number, fixedColor?: number): { color: number; pixels: Array<[number, number]> } {
  const rolled = randomByte() & 0xfe; // GTIA ignores bit 0
  const color = fixedColor ?? rolled;
  const pixels: Array<[number, number]> = [];
  MARKER_SHAPE_ROWS.forEach((bits, row) => {
    const b = bits & randomByte();
    if (b & 0b00010000) pixels.push([0, row]);
    if (b & 0b00001000) pixels.push([1, row]);
  });
  return { color, pixels };
}

/**
 * Where a marker's 2 × 2 dot sits, in chart PM units from the top-left of the first sector:
 * the left lit column is the marker's column; the two rows are row − 1 and row
 * (R: SELECTWARP offsets 61 and 63 against the chart's 64-pixel borders).
 */
export function markerOrigin(p: ChartPoint): { col: number; row: number } {
  return { col: p.col & 0x7f, row: (p.row & 0x7f) - 1 };
}
