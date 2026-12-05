import { describe, expect, it } from 'vitest';
import { circleBox, fullscreenButtonBox, layoutBoxes, overlaps, STICK_DEADZONE, stickFromOffset, TOUCH_KEYS, touchLayout, type Box, type TouchLayout } from './touchLayout';
import { FRAME_W, frameHeight } from '../render/Renderer';
import { moveInShipFrame } from '../sim/motion';
import { projectPoint } from '../render/projection';

/** CSS viewports of the test devices (game area inside browser bars), with their pixel ratios. */
const VIEWPORTS: Array<[name: string, w: number, h: number, dpr: number]> = [
  ['Fold inner portrait', 852, 790, 2.4375],
  ['Fold inner landscape', 883, 760, 2.4375],
  ['Fold outer portrait', 443, 880, 2.4375],
  ['Fold outer landscape', 970, 380, 2.4375],
  ['Fold outer landscape, installed', 970, 443, 2.4375],
  ['iPad portrait', 820, 1106, 2],
  ['iPad landscape', 1180, 750, 2],
  ['small phone portrait', 375, 667, 2],
  ['small phone landscape', 667, 340, 2],
  ['desktop', 1280, 800, 1],
];

function controlBoxes(l: TouchLayout): Array<[string, Box]> {
  const out: Array<[string, Box]> = [
    ['stick', circleBox(l.stick)],
    ['fire', circleBox(l.fire)],
    ...l.keys.map((b, i): [string, Box] => [TOUCH_KEYS[i].label, b]),
  ];
  if (l.speed.kind === 'strip') l.speed.digits.forEach((b, i) => out.push([`speed${i}`, b]));
  else out.push(['minus', l.speed.minus], ['digit', l.speed.digit], ['plus', l.speed.plus]);
  return out;
}

describe('touch layout (bend 1)', () => {
  for (const [name, w, h, dpr] of VIEWPORTS) {
    it(`${name}: controls fit, never cover the frame or each other`, () => {
      const l = touchLayout(w, h, dpr);
      const f = l.frame;
      expect(Number.isInteger(f.k)).toBe(true);
      expect(f.w).toBeCloseTo((FRAME_W * f.k) / dpr);
      expect(f.h).toBeCloseTo(frameHeight(f.k) / dpr);
      expect(f.x).toBeGreaterThanOrEqual(0);
      expect(f.y).toBeGreaterThanOrEqual(0);
      expect(f.x + f.w).toBeLessThanOrEqual(w + 0.01);
      expect(f.y + f.h).toBeLessThanOrEqual(h + 0.01);
      const boxes = controlBoxes(l);
      for (const [id, b] of boxes) {
        expect(b.x, id).toBeGreaterThanOrEqual(0);
        expect(b.y, id).toBeGreaterThanOrEqual(0);
        expect(b.x + b.w, id).toBeLessThanOrEqual(w + 0.01);
        expect(b.y + b.h, id).toBeLessThanOrEqual(h + 0.01);
        expect(overlaps(b, f), `${id} covers the frame`).toBe(false);
        expect(overlaps(b, l.playArea), `${id} covers the chart`).toBe(false);
      }
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          expect(overlaps(boxes[i][1], boxes[j][1]), `${boxes[i][0]} / ${boxes[j][0]}`).toBe(false);
        }
      }
      // Comfortable targets: keys at least 30 CSS px, the stick and FIRE bigger.
      for (const b of l.keys) expect(b.w).toBeGreaterThanOrEqual(30);
      expect(l.stick.r * 2).toBeGreaterThanOrEqual(60);
      expect(l.fire.r * 2).toBeGreaterThanOrEqual(60);
    });
  }

  it('landscape phones use side columns, portrait screens a band below', () => {
    expect(touchLayout(970, 380, 2.4375).mode).toBe('side');
    expect(touchLayout(443, 880, 2.4375).mode).toBe('bottom');
    expect(touchLayout(820, 1106, 2).mode).toBe('bottom');
    expect(touchLayout(1180, 750, 2).mode).toBe('side');
  });

  it('gives up at most a little of the frame', () => {
    // Fold inner landscape: the full-screen frame would be k = 15 (device px); with controls ≥ 10.
    expect(touchLayout(883, 760, 2.4375).frame.k).toBeGreaterThanOrEqual(10);
    expect(touchLayout(1180, 750, 2).frame.k).toBeGreaterThanOrEqual(11);
  });
});

describe('virtual stick mapping (bend 1, MANUAL_SPEC §4)', () => {
  const r = 60;
  it('stays centred inside the dead zone', () => {
    expect(stickFromOffset(0, 0, r)).toEqual({ x: 0, y: 0 });
    expect(stickFromOffset(r * STICK_DEADZONE * 0.9, 0, r)).toEqual({ x: 0, y: 0 });
  });

  it('eight directions; finger up is stick forward (y −1) like the arrow keys', () => {
    expect(stickFromOffset(40, 0, r)).toEqual({ x: 1, y: 0 });
    expect(stickFromOffset(-40, 0, r)).toEqual({ x: -1, y: 0 });
    expect(stickFromOffset(0, -40, r)).toEqual({ x: 0, y: -1 });
    expect(stickFromOffset(0, 40, r)).toEqual({ x: 0, y: 1 });
    expect(stickFromOffset(30, -30, r)).toEqual({ x: 1, y: -1 });
    expect(stickFromOffset(-30, 30, r)).toEqual({ x: -1, y: 1 });
    // 20° off the horizontal is still straight right.
    expect(stickFromOffset(40, 40 * Math.tan((20 * Math.PI) / 180), r)).toEqual({ x: 1, y: 0 });
    // Beyond the rim it keeps the direction.
    expect(stickFromOffset(500, 0, r)).toEqual({ x: 1, y: 0 });
  });

  it('the Aft view reverses the touch stick on screen, as the real stick (M §II)', () => {
    const stick = stickFromOffset(40, 0, r); // drag right
    const colAfter = (view: 'FRONT' | 'AFT') => {
      const p = { x: 0, y: 0, z: view === 'FRONT' ? 2000 : -2000 };
      const before = projectPoint(p.x, p.y, p.z, view)!.col;
      for (let i = 0; i < 4; i++) moveInShipFrame(p, stick, 0);
      return projectPoint(p.x, p.y, p.z, view)!.col - before;
    };
    // Front: stick right swings what is ahead to the left; aft: the view moves the other way.
    expect(colAfter('FRONT')).toBeLessThan(0);
    expect(colAfter('AFT')).toBeGreaterThan(0);
    // Forward: front objects rise (dive), aft objects sink.
    const up = stickFromOffset(0, -40, r);
    const rowAfter = (view: 'FRONT' | 'AFT') => {
      const p = { x: 0, y: 0, z: view === 'FRONT' ? 2000 : -2000 };
      const before = projectPoint(p.x, p.y, p.z, view)!.row;
      for (let i = 0; i < 4; i++) moveInShipFrame(p, up, 0);
      return projectPoint(p.x, p.y, p.z, view)!.row - before;
    };
    expect(Math.sign(rowAfter('FRONT'))).toBe(-Math.sign(rowAfter('AFT')));
  });
});

// The small full-screen button during play: in a free corner, never on the frame or a control.
describe('full-screen button during play', () => {
  for (const [name, w, h, dpr] of VIEWPORTS) {
    it(`${name}: inside the screen, clear of the frame and the controls`, () => {
      const l = touchLayout(w, h, dpr);
      const b = fullscreenButtonBox(l, w, h);
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.x + b.w).toBeLessThanOrEqual(w);
      expect(b.y + b.h).toBeLessThanOrEqual(h);
      for (const c of layoutBoxes(l)) expect(overlaps(b, c), JSON.stringify(c)).toBe(false);
    });
  }
});
