import { describe, expect, it } from 'vitest';
import { createRng } from '../core/rng';
import { calcWarp } from '../rules/warp';
import { ARRIVAL_MARKER_COLOR, CHART_CURSOR_ROM_UNITS_PER_LOOP, CHART_CURSOR_UNITS_PER_LOOP, ChartCursorMover, markerLook, markerOrigin, type ChartStick } from './chartCursor';
import { CHART_START, chartSector, Hyperwarp, HYPERSPACE_VELOCITY, MARKER_CENTER_COL, steeredArrival, vicinityIndex, WARP_NEW_VELOCITY, type WarpEvent } from './hyperwarp';
import { approachVelocity } from './motion';
import { LOOP_HZ } from '../rules/timing';
import { combineChartStick, padChartAxis } from '../input/Input';
import { stickVector, CHART_STICK_DEADZONE, CHART_STICK_FULL } from '../ui/touchLayout';

/** Loops per PM pixel at a full push. */
const LPP = 1 / CHART_CURSOR_UNITS_PER_LOOP;

/** Hold `stick` for `loops` game loops from `p`. */
function hold(p: { col: number; row: number }, stick: ChartStick, loops: number, m = new ChartCursorMover()) {
  const path = [p];
  for (let i = 0; i < loops; i++) {
    p = m.step(p, stick);
    path.push(p);
  }
  return { p, path };
}

describe('§17.5 chart cursor rate (R: SELECTWARP)', () => {
  it('a held stick moves 1 PM pixel every loop: twice the ROM rate (bend)', () => {
    expect(CHART_CURSOR_ROM_UNITS_PER_LOOP).toBe(0.5); // ROM: 1 PM pixel every other loop
    expect(CHART_CURSOR_UNITS_PER_LOOP).toBe(2 * CHART_CURSOR_ROM_UNITS_PER_LOOP);
    const { path } = hold(CHART_START, { x: 1, y: 0 }, 8);
    expect(path.map((q) => q.col - CHART_START.col)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(path.every((q) => q.row === CHART_START.row)).toBe(true);
  });

  it('a full push crosses one sector in 8 loops sideways, 16 up or down, pixel by pixel', () => {
    const start = { col: 8 * 4, row: 16 * 2 };
    const right = hold(start, { x: 1, y: 0 }, 8);
    expect(chartSector(right.p)).toEqual({ x: 5, y: 2 });
    // Never more than one PM pixel per loop: smooth, not a jump.
    for (let i = 1; i < right.path.length; i++) expect(Math.abs(right.path[i].col - right.path[i - 1].col)).toBeLessThanOrEqual(1);
    const down = hold(start, { x: 0, y: 1 }, 16);
    expect(chartSector(down.p)).toEqual({ x: 4, y: 3 });
    expect(hold(start, { x: 0, y: 1 }, 15).p.row).toBe(start.row + 15);
  });

  it('at ~60 loops a second: 7.5 sectors a second across, 3.75 up or down', () => {
    const second = hold({ col: 0, row: 0 }, { x: 1, y: 1 }, LOOP_HZ).p;
    expect(second.col / 8).toBe(7.5);
    expect(second.row / 16).toBe(3.75);
  });

  it('left and forward move the other way; the chart wraps at 128 (AND $7F)', () => {
    expect(hold({ col: 0, row: 0 }, { x: -1, y: -1 }, 1).p).toEqual({ col: 127, row: 127 });
    expect(hold({ col: 127, row: 127 }, { x: 1, y: 1 }, 1).p).toEqual({ col: 0, row: 0 });
  });

  it('a partial push moves at that fraction of the full rate (touch, gamepad)', () => {
    expect(hold({ col: 40, row: 40 }, { x: 0.5, y: 0 }, 60).p.col).toBe(70);
    expect(hold({ col: 40, row: 40 }, { x: 0, y: -0.25 }, 60).p.row).toBe(40 - 15);
    // A slight push creeps a few pixels: under one sector in a second.
    const slight = hold({ col: 40, row: 40 }, { x: 0.1, y: 0 }, 60).p.col - 40;
    expect(slight).toBeGreaterThanOrEqual(2);
    expect(slight).toBeLessThan(8);
  });

  it('a released axis forgets the banked part of a pixel', () => {
    const m = new ChartCursorMover();
    let p = { col: 10, row: 10 };
    p = m.step(p, { x: 0.5, y: 0 }); // half a pixel banked
    p = m.step(p, { x: 0, y: 0 });
    p = m.step(p, { x: 0.5, y: 0 });
    expect(p.col).toBe(10);
  });

  it('the place inside the sector is kept and changes WARP ENERGY ("null points", §12.3)', () => {
    const from = CHART_START;
    const a = hold(from, { x: 1, y: 0 }, LPP * 16).p; // one sector right, same place in it
    const b = hold(from, { x: 1, y: 0 }, LPP * 19).p; // three pixels further, same sector
    expect(chartSector(a)).toEqual(chartSector(b));
    expect(calcWarp(from.col, from.row, b.col, b.row).units).toBeGreaterThan(calcWarp(from.col, from.row, a.col, a.row).units);
  });
});

describe('§17.5 off-centre cursor lands with its offset (Phase 8 landing)', () => {
  function flyNovice(arrival: { col: number; row: number }) {
    const w = new Hyperwarp();
    w.departure = { ...CHART_START };
    w.arrival = arrival;
    w.engage('NOVICE');
    const rng = createRng(1979);
    let v = 12;
    let complete: Extract<WarpEvent, { type: 'complete' }> | null = null;
    for (let i = 0; i < 4000 && !complete; i++) {
      v = approachVelocity(v, w.engaged ? WARP_NEW_VELOCITY : 0);
      for (const e of w.loop({ velocity: v, front: true, level: 'NOVICE', turn: { x: 0, y: 0 }, randomByte: () => Math.floor(rng() * 256) })) {
        if (e.type === 'complete') complete = e;
      }
    }
    expect(v >= HYPERSPACE_VELOCITY || complete).toBeTruthy();
    return complete!;
  }

  it('cursor moved by the stick to the top-left and bottom-right of a sector lands there', () => {
    // Drive the cursor with the stick to sector (11, 2), first near its top-left, then bottom-right.
    const m = new ChartCursorMover();
    let p = hold(CHART_START, { x: 1, y: -1 }, LPP * 32, m).p; // +32 columns, −32 rows
    p = hold(p, { x: -1, y: -1 }, LPP * 6, m).p;
    expect(chartSector(p)).toEqual({ x: 11, y: 2 });
    const topLeft = flyNovice(p);
    expect(topLeft.arrival).toEqual(steeredArrival(p, MARKER_CENTER_COL, 118));
    expect(topLeft.sector).toEqual({ x: 11, y: 2 });
    expect(topLeft.vicinityIndex).toBe(vicinityIndex(p.row));

    const q = hold(hold(p, { x: 1, y: 0 }, LPP * 2, m).p, { x: 0, y: 1 }, LPP * 12, m).p;
    expect(chartSector(q)).toEqual({ x: 11, y: 2 });
    const bottomRight = flyNovice(q);
    expect(bottomRight.arrival).toEqual(steeredArrival(q, MARKER_CENTER_COL, 118));
    expect(bottomRight.arrival.col % 8).not.toBe(topLeft.arrival.col % 8);
    expect(bottomRight.vicinityIndex).not.toBe(topLeft.vicinityIndex);
  });
});

describe('touch and gamepad: analogue push for the chart (bend 1)', () => {
  const r = 50;
  it('inside the dead zone the stick is centred; at the edge it is a full push', () => {
    expect(stickVector(r * CHART_STICK_DEADZONE * 0.9, 0, r)).toEqual({ x: 0, y: 0 });
    expect(stickVector(r * CHART_STICK_FULL, 0, r)).toEqual({ x: 1, y: 0 });
    expect(stickVector(0, -2 * r, r)).toEqual({ x: 0, y: -1 });
  });

  it('a slight push is a small fraction, growing with the distance', () => {
    const slight = stickVector(r * 0.2, 0, r).x;
    const half = stickVector(r * 0.5, 0, r).x;
    expect(slight).toBeGreaterThan(0);
    expect(slight).toBeLessThan(0.1);
    expect(half).toBeGreaterThan(slight);
    expect(half).toBeLessThan(1);
  });

  it('a full diagonal push is (±1, ±1) like the 800 stick; any angle is allowed', () => {
    const d = stickVector(r, r, r);
    expect(d.x).toBeCloseTo(1);
    expect(d.y).toBeCloseTo(1);
    const shallow = stickVector(r, r * 0.3, r);
    expect(shallow.x).toBeCloseTo(1);
    expect(shallow.y).toBeCloseTo(0.3);
  });

  it('gamepad: the D-pad is a full push, the stick is scaled beyond its dead zone', () => {
    expect(padChartAxis(0, false, true)).toBe(1);
    expect(padChartAxis(0, true, false)).toBe(-1);
    expect(padChartAxis(0.1, false, false)).toBe(0);
    expect(padChartAxis(0.5, false, false)).toBeGreaterThan(0);
    expect(padChartAxis(0.5, false, false)).toBeLessThan(1);
    expect(padChartAxis(-1, false, false)).toBe(-1);
  });

  it('keys and the mouse give the digital stick when nothing analogue is pushed', () => {
    expect(combineChartStick({ x: 1, y: -1 }, { x: 0, y: 0 }, { x: 1, y: -1 })).toEqual({ x: 1, y: -1 });
    expect(combineChartStick({ x: 1, y: 0 }, { x: 0.2, y: 0 }, { x: 0, y: 0 })).toEqual({ x: 0.2, y: 0 });
  });
});

describe('§17.5 / §17.13 the markers look like the ROM (R: GAMELOOP steps 6 and 15)', () => {
  it('the dot is 2 PM columns × 2 rows, ANDed with RANDOM every loop', () => {
    expect(markerLook(() => 0xff).pixels).toEqual([[0, 0], [1, 0], [0, 1], [1, 1]]);
    expect(markerLook(() => 0x00).pixels).toEqual([]);
    expect(markerLook(() => 0b00010000).pixels).toEqual([[0, 0], [0, 1]]);
  });

  it('colour and pixels scramble: over many loops every pixel pattern and many colours appear', () => {
    const rng = createRng(7);
    const byte = () => Math.floor(rng() * 256);
    const patterns = new Set<string>();
    const colours = new Set<number>();
    for (let i = 0; i < 2000; i++) {
      const l = markerLook(byte);
      patterns.add(JSON.stringify(l.pixels));
      colours.add(l.color);
      expect(l.color & 1).toBe(0);
    }
    expect(patterns.size).toBe(16);
    expect(colours.size).toBeGreaterThan(100);
  });

  it('the arrival marker (cursor) keeps COLPF3 light pink $5E while its pixels scramble', () => {
    const rng = createRng(3);
    const byte = () => Math.floor(rng() * 256);
    const patterns = new Set<string>();
    for (let i = 0; i < 500; i++) {
      const l = markerLook(byte, ARRIVAL_MARKER_COLOR);
      expect(l.color).toBe(0x5e);
      patterns.add(JSON.stringify(l.pixels));
    }
    expect(patterns.size).toBe(16);
  });

  it('the dot sits at the marker column and rows row−1..row (offsets 61 and 63)', () => {
    expect(markerOrigin(CHART_START)).toEqual({ col: 0x43, row: 0x46 });
  });
});
