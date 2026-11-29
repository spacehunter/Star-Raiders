import { describe, expect, it } from 'vitest';
import { attractConsoleRect, frameRectAt } from './layout';
import { circleBox, overlaps, TOUCH_KEYS, touchLayout, type Box, type TouchLayout } from './touchLayout';
import { FRAME_LINES, FRAME_W } from '../render/Renderer';

/**
 * Game areas (CSS px, inside the safe-area insets) of the test devices in both orientations:
 * the iPad as a home-screen web app (status bar 20 px), the Pixel Fold's two screens, phones.
 */
const SCREENS: Array<[name: string, portrait: [number, number], landscape: [number, number], dpr: number]> = [
  ['iPad 8th gen, home-screen app', [810, 1060], [1080, 790], 2],
  ['iPad 8th gen, no status bar', [810, 1080], [1080, 810], 2],
  ['iPad Pro 13', [1032, 1356], [1376, 1012], 2],
  ['Pixel Fold inner', [852, 790], [883, 760], 2.4375],
  ['Pixel Fold outer', [443, 880], [970, 443], 2.4375],
  ['iPhone 15', [393, 793], [734, 393], 3],
  ['small phone', [375, 667], [667, 340], 2],
];

/** A tap target this tall at least (the attract buttons' CSS min-height). */
const TAP = 44;

function inside(b: Box, W: number, H: number, id: string): void {
  expect(b.x, `${id} left`).toBeGreaterThanOrEqual(-0.01);
  expect(b.y, `${id} top`).toBeGreaterThanOrEqual(-0.01);
  expect(b.x + b.w, `${id} right`).toBeLessThanOrEqual(W + 0.01);
  expect(b.y + b.h, `${id} bottom`).toBeLessThanOrEqual(H + 0.01);
}

function controls(l: TouchLayout): Array<[string, Box]> {
  const out: Array<[string, Box]> = [
    ['stick', circleBox(l.stick)],
    ['fire', circleBox(l.fire)],
    ...l.keys.map((b, i): [string, Box] => [TOUCH_KEYS[i].label, b]),
  ];
  if (l.speed.kind === 'strip') l.speed.digits.forEach((b, i) => out.push([`speed${i}`, b]));
  else out.push(['minus', l.speed.minus], ['digit', l.speed.digit], ['plus', l.speed.plus]);
  return out;
}

describe('layout in portrait and landscape (rotation)', () => {
  for (const [name, portrait, landscape, dpr] of SCREENS) {
    for (const [orient, [W, H]] of [['portrait', portrait], ['landscape', landscape]] as const) {
      it(`${name} ${orient}: SELECT / START sit on the panel band, inside the viewport`, () => {
        const f = frameRectAt(W, H, dpr);
        inside(f, W, H, 'frame');
        const c = attractConsoleRect(W, H, dpr);
        inside(c, W, H, 'console');
        // On the band under the playfield, at the bottom of the frame.
        expect(c.y + c.h).toBeCloseTo(f.y + FRAME_LINES * f.k, 0);
        expect(c.y).toBeGreaterThan(f.y + f.h / 2);
        // The 44 px tap target, centred on the band, is still on screen.
        const cy = c.y + c.h / 2;
        expect(cy - Math.max(c.h, TAP) / 2).toBeGreaterThanOrEqual(0);
        expect(cy + Math.max(c.h, TAP) / 2).toBeLessThanOrEqual(H);
        // SELECT and START (11 title-line characters, the 16-pixel gap and padding) fit across.
        expect((11 * 8 + 16 + 16) * c.k).toBeLessThanOrEqual(c.w);
      });

      it(`${name} ${orient}: frame and every touch control on screen, none covering another`, () => {
        const l = touchLayout(W, H, dpr);
        inside(l.frame, W, H, 'frame');
        const boxes = controls(l);
        for (const [id, b] of boxes) {
          inside(b, W, H, id);
          expect(overlaps(b, l.frame), `${id} covers the frame`).toBe(false);
        }
        for (let i = 0; i < boxes.length; i++)
          for (let j = i + 1; j < boxes.length; j++) expect(overlaps(boxes[i][1], boxes[j][1]), `${boxes[i][0]} / ${boxes[j][0]}`).toBe(false);
      });
    }

    it(`${name}: landscape puts the controls in side columns, in thumb reach`, () => {
      const [W, H] = landscape;
      const l = touchLayout(W, H, dpr);
      expect(l.mode).toBe('side');
      // Every control in the outer columns, and in the lower part of the screen.
      for (const [id, b] of controls(l)) {
        expect(b.x + b.w <= l.frame.x + 0.01 || b.x >= l.frame.x + l.frame.w - 0.01, `${id} in a side column`).toBe(true);
        // Tablets: nothing up in the top corners (phones need the whole column height).
        if (H > 600) expect(b.y + b.h / 2, `${id} low enough for a thumb`).toBeGreaterThan(H * 0.45);
      }
    });

    it(`${name}: portrait → landscape → portrait lays out the same as a fresh start`, () => {
      const [W, H] = portrait;
      const a = touchLayout(W, H, dpr);
      touchLayout(H, W, dpr);
      expect(touchLayout(W, H, dpr)).toEqual(a);
      expect(attractConsoleRect(W, H, dpr)).toEqual(attractConsoleRect(...portrait, dpr));
    });
  }

  it('landscape frames stay large: the touch columns cost a few scale steps at most on tablets', () => {
    for (const [W, H, dpr] of [[1080, 790, 2], [1376, 1012, 2], [883, 760, 2.4375]] as const) {
      const full = frameRectAt(W, H, dpr).k * dpr;
      const k = touchLayout(W, H, dpr).frame.k;
      expect(full - k, `${W}x${H}`).toBeLessThanOrEqual(3);
      expect((FRAME_W * k) / dpr / W, `${W}x${H} frame width share`).toBeGreaterThanOrEqual(0.7);
    }
  });
});
