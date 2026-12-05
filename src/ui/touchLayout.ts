/**
 * Where the touch controls go (OVERHAUL_PLAN Part 4 bend 1: touch on mobile).
 *
 * The controls never cover the game: the 160 × 110.5 frame gives up whole-number scale steps
 * until the controls fit beside it (side columns, landscape-like screens) or under it (a band,
 * portrait-like screens), whichever leaves the bigger frame. The playfield centre and the panel
 * readouts are therefore always clear.
 *
 *   side:           ┌──────────┐              bottom:   ┌──────────┐
 *                   │  frame   │  [C S]                 │  frame   │
 *            [F A]  │          │  [T M]                 └──────────┘
 *            [G L]  │          │  [H P]         [0][1][2][3][4][5][6][7][8][9]
 *                   │          │  [- 6 +]       [F][A][G][L][C][S][T][M][H][P]
 *            (stick)└──────────┘  (FIRE)        (stick)                (FIRE)
 *
 * Landscape screens (tablets and phones held sideways, the usual way to play) get the side
 * columns whenever they cost at most one scale step; the columns hang from the bottom edge so
 * every control is in thumb reach.
 *
 * All sizes are CSS pixels; the frame's scale `k` is in device pixels so it stays a whole number.
 */
import { FRAME_LINES, FRAME_W, frameHeight } from '../render/Renderer';
import type { Stick } from '../sim/motion';
import type { Action } from '../input/Input';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Circle {
  cx: number;
  cy: number;
  r: number;
}

/** The ten command keys of the key row, with the manual's letters (§5). */
export const TOUCH_KEYS: ReadonlyArray<{ label: string; action: Action }> = [
  { label: 'F', action: 'FRONT' },
  { label: 'A', action: 'AFT' },
  { label: 'G', action: 'CHART' },
  { label: 'L', action: 'LRS' },
  { label: 'C', action: 'COMPUTER' },
  { label: 'S', action: 'SHIELDS' },
  { label: 'T', action: 'TRACKING' },
  { label: 'M', action: 'MANUAL_TARGET' },
  { label: 'H', action: 'HYPERWARP' },
  { label: 'P', action: 'PAUSE' },
];

export type SpeedControl =
  | { kind: 'strip'; digits: Box[] }
  | { kind: 'stepper'; minus: Box; digit: Box; plus: Box };

export interface TouchLayout {
  mode: 'side' | 'bottom';
  /** The frame in CSS pixels; `k` is device pixels per frame pixel (a whole number). */
  frame: Box & { k: number };
  /** The part of the screen no control covers (the Galactic Chart is drawn there). */
  playArea: Box;
  stick: Circle;
  fire: Circle;
  /** One box per TOUCH_KEYS entry, same order. */
  keys: Box[];
  speed: SpeedControl;
}

const PAD = 6;
const GAP = 6;
const BTN_MIN = 30;
const BTN_MAX = 52;
/** Side columns narrower than this would make the keys and the stick too small to hit. */
const COL_MIN = 2 * 40 + GAP + 2 * PAD;
const SIDE_BTN_MIN = 36;
/** Side columns this wide fit full-size keys and a big stick. */
const COMFORT_COL = 140;
const STICK_MAX = 150;
const FIRE_MAX = 112;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Frame size in CSS pixels at device scale k. */
function frameCss(k: number, dpr: number): { w: number; h: number } {
  return { w: (FRAME_W * k) / dpr, h: frameHeight(k) / dpr };
}

/** Side columns: the frame centred, keys at the top of each column, stick and FIRE at the bottom. */
function sideLayout(W: number, H: number, dpr: number, k: number): TouchLayout | null {
  const f = frameCss(k, dpr);
  const colW = Math.floor((W - f.w) / 2);
  if (colW < COL_MIN || f.h > H - 2 * PAD) return null;
  let btn = clamp(Math.floor((colW - 2 * PAD - GAP) / 2), BTN_MIN, BTN_MAX);
  let fireD = Math.min(colW - 2 * PAD, FIRE_MAX);
  // The right column is the tall one: 3 key rows, the speed stepper, FIRE.
  const rightH = () => 4 * btn + 4 * GAP + fireD + 2 * PAD;
  while (rightH() > H && btn > SIDE_BTN_MIN) btn--;
  while (rightH() > H && fireD > 72) fireD--;
  if (rightH() > H) return null;
  const stickD = Math.min(colW - 2 * PAD, STICK_MAX, H - (2 * btn + GAP) - 2 * PAD - 2 * GAP);
  if (stickD < 84) return null;

  const fx = Math.round((W - f.w) / 2 * dpr) / dpr;
  const fy = Math.round((H - f.h) / 2 * dpr) / dpr;
  const leftX = (colW - (2 * btn + GAP)) / 2;
  const rightX = fx + f.w + (W - fx - f.w - (2 * btn + GAP)) / 2;
  // Each column is anchored to the bottom, where the thumbs rest: the keys sit just above the
  // stick (left) and FIRE (right), a little apart from them, never up in the far corners.
  const rightRows = 4 * btn + 3 * GAP; // C S / T M / H P / − digit +
  const rightTop = H - PAD - fireD - (GAP + Math.min(2 * GAP, H - 2 * PAD - fireD - rightRows - GAP)) - rightRows;
  const leftRows = 2 * btn + GAP; // F A / G L
  const leftTop = H - PAD - stickD - (GAP + Math.min(2 * GAP, H - 2 * PAD - stickD - leftRows - GAP)) - leftRows;
  const grid = (x0: number, y0: number, row: number, col: number): Box => ({ x: x0 + col * (btn + GAP), y: y0 + row * (btn + GAP), w: btn, h: btn });
  const keys: Box[] = [
    grid(leftX, leftTop, 0, 0), grid(leftX, leftTop, 0, 1), // F A
    grid(leftX, leftTop, 1, 0), grid(leftX, leftTop, 1, 1), // G L
    grid(rightX, rightTop, 0, 0), grid(rightX, rightTop, 0, 1), // C S
    grid(rightX, rightTop, 1, 0), grid(rightX, rightTop, 1, 1), // T M
    grid(rightX, rightTop, 2, 0), grid(rightX, rightTop, 2, 1), // H P
  ];
  const stepY = rightTop + 3 * (btn + GAP);
  const third = (2 * btn + GAP - 2 * 2) / 3;
  const speed: SpeedControl = {
    kind: 'stepper',
    minus: { x: rightX, y: stepY, w: third, h: btn },
    digit: { x: rightX + third + 2, y: stepY, w: third, h: btn },
    plus: { x: rightX + 2 * (third + 2), y: stepY, w: third, h: btn },
  };
  const leftCx = colW / 2;
  const rightCx = fx + f.w + (W - fx - f.w) / 2;
  return {
    mode: 'side',
    frame: { x: fx, y: fy, w: f.w, h: f.h, k },
    playArea: { x: fx, y: 0, w: f.w, h: H },
    stick: { cx: leftCx, cy: H - PAD - stickD / 2, r: stickD / 2 },
    fire: { cx: rightCx, cy: H - PAD - fireD / 2, r: fireD / 2 },
    keys,
    speed,
  };
}

/** A band under the frame: the 0–9 strip, the key row, then stick (left) and FIRE (right). */
function bottomLayout(W: number, H: number, dpr: number, k: number): TouchLayout | null {
  const f = frameCss(k, dpr);
  if (f.w > W - 2 * PAD) return null;
  const btn = clamp(Math.floor((W - 2 * PAD - 9 * GAP) / 10), BTN_MIN, BTN_MAX);
  if (10 * btn + 9 * GAP > W - 2 * PAD) return null;
  const room = H - f.h - PAD; // under the frame
  const rowsH = 2 * btn + 2 * GAP;
  const stickD = Math.min(STICK_MAX, Math.floor((W - 3 * PAD) / 2), room - rowsH - 2 * PAD);
  if (stickD < 90) return null;
  const blockH = rowsH + stickD + 2 * PAD;
  const top = H - blockH; // controls block, anchored to the bottom (thumb reach)
  const fx = Math.round((W - f.w) / 2 * dpr) / dpr;
  const fy = Math.round(Math.max(PAD, (top - f.h) / 2) * dpr) / dpr;
  const rowW = 10 * btn + 9 * GAP;
  const x0 = (W - rowW) / 2;
  const row = (r: number) => Array.from({ length: 10 }, (_, i): Box => ({ x: x0 + i * (btn + GAP), y: top + PAD + r * (btn + GAP), w: btn, h: btn }));
  const fireD = Math.min(FIRE_MAX, stickD);
  const stickTop = top + PAD + rowsH;
  return {
    mode: 'bottom',
    frame: { x: fx, y: fy, w: f.w, h: f.h, k },
    playArea: { x: 0, y: 0, w: W, h: top },
    stick: { cx: PAD + stickD / 2 + (W > 600 ? PAD * 3 : 0), cy: stickTop + stickD / 2, r: stickD / 2 },
    fire: { cx: W - PAD - fireD / 2 - (W > 600 ? PAD * 3 : 0), cy: stickTop + stickD / 2, r: fireD / 2 },
    keys: row(1),
    speed: { kind: 'strip', digits: row(0) },
  };
}

/** The largest frame scale (device pixels) that fits the whole viewport. */
function maxScale(W: number, H: number, dpr: number): number {
  return Math.max(1, Math.floor(Math.min((W * dpr) / FRAME_W, (H * dpr) / FRAME_LINES)));
}

/**
 * Lay out the touch controls for a W × H CSS-pixel game area. Tries both arrangements from the
 * biggest frame down. Portrait keeps the one with the larger frame (ties: the band below);
 * landscape keeps the side columns unless the band gives a frame two or more steps bigger.
 */
export function touchLayout(W: number, H: number, dpr = 1): TouchLayout {
  const kmax = maxScale(W, H, dpr);
  const best = (fn: typeof sideLayout): TouchLayout | null => {
    for (let k = kmax; k >= 1; k--) {
      const l = fn(W, H, dpr, k);
      if (l) return l;
    }
    return null;
  };
  let side = best(sideLayout);
  const bottom = best(bottomLayout);
  const landscape = W > H;
  // Landscape: thumbs hold the sides, so side columns win unless they cost more than one step.
  const sideWins = (s: TouchLayout, b: TouchLayout) => (landscape ? s.frame.k >= b.frame.k - 1 : s.frame.k > b.frame.k);
  // Narrow side columns make small keys and a small stick: give up one more scale step for
  // comfortable ones when that is enough (e.g. the iPad in landscape) and side columns still win.
  if (side && side.frame.k > 1 && side.frame.x < COMFORT_COL) {
    const roomier = sideLayout(W, H, dpr, side.frame.k - 1);
    if (roomier && roomier.frame.x >= COMFORT_COL && (!bottom || sideWins(roomier, bottom))) side = roomier;
  }
  if (side && bottom) return sideWins(side, bottom) ? side : bottom;
  return side ?? bottom ?? sideLayout(W, H, dpr, 1) ?? bottomFallback(W, H, dpr);
}

/** Very small screens: the frame at scale 1 and the controls squeezed under it. */
function bottomFallback(W: number, H: number, dpr: number): TouchLayout {
  const f = frameCss(1, dpr);
  const btn = Math.max(20, Math.floor((W - 2 * PAD - 9 * 2) / 10));
  const top = Math.min(H - 2 * btn - 80, f.h + PAD);
  const row = (r: number) => Array.from({ length: 10 }, (_, i): Box => ({ x: PAD + i * (btn + 2), y: top + r * (btn + 2), w: btn, h: btn }));
  return {
    mode: 'bottom',
    frame: { x: (W - f.w) / 2, y: 0, w: f.w, h: f.h, k: 1 },
    playArea: { x: 0, y: 0, w: W, h: top },
    stick: { cx: 40 + PAD, cy: H - 40 - PAD, r: 40 },
    fire: { cx: W - 40 - PAD, cy: H - 40 - PAD, r: 40 },
    keys: row(1),
    speed: { kind: 'strip', digits: row(0) },
  };
}

/** Finger travel, as a fraction of the stick's radius, before the stick leaves the centre. */
export const STICK_DEADZONE = 0.28;

/**
 * The digital stick for a finger at (dx, dy) from the stick's centre (screen pixels, y down):
 * eight 45° sectors like the 800's joystick, centred inside the dead zone. Finger up is the
 * stick pushed forward (y −1), as the arrow keys; the Aft view reverses what it does on screen
 * in the game itself (sim/motion.ts), exactly as with the real stick.
 */
export function stickFromOffset(dx: number, dy: number, radius: number): Stick {
  if (Math.hypot(dx, dy) < STICK_DEADZONE * radius) return { x: 0, y: 0 };
  const sector = ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8;
  const DIRS: ReadonlyArray<Stick> = [
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
    { x: -1, y: 1 },
    { x: -1, y: 0 },
    { x: -1, y: -1 },
    { x: 0, y: -1 },
    { x: 1, y: -1 },
  ];
  return DIRS[sector];
}

/** Rectangles overlap (touching edges do not count). */
export function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export function circleBox(c: Circle): Box {
  return { x: c.cx - c.r, y: c.cy - c.r, w: 2 * c.r, h: 2 * c.r };
}

/** Chart cursor (bend 1): finger travel, as a fraction of the radius, before the cursor creeps. */
export const CHART_STICK_DEADZONE = 0.12;
/** Chart cursor: finger travel, as a fraction of the radius, that is a full push (the ROM rate). */
export const CHART_STICK_FULL = 0.85;
/** Chart cursor: response curve, so small pushes are fine (pixel by pixel) and the edge is full. */
export const CHART_STICK_CURVE = 1.5;

/**
 * The analogue stick for the Galactic Chart cursor (MANUAL_SPEC §4, §17.5; bend 1): each axis
 * −1..+1, scaled by how far the finger is from the centre, in its true direction. The circle maps
 * onto the square, so a full diagonal push is (±1, ±1) like the 800's stick held diagonally.
 */
export function stickVector(dx: number, dy: number, radius: number): { x: number; y: number } {
  const d = Math.hypot(dx, dy);
  const dz = CHART_STICK_DEADZONE * radius;
  if (d <= dz || radius <= 0) return { x: 0, y: 0 };
  const t = Math.min(1, (d - dz) / ((CHART_STICK_FULL - CHART_STICK_DEADZONE) * radius));
  const m = Math.pow(t, CHART_STICK_CURVE);
  const ux = dx / d;
  const uy = dy / d;
  const k = m / Math.max(Math.abs(ux), Math.abs(uy));
  const clean = (v: number) => (Math.abs(v) < 1e-9 ? 0 : Math.max(-1, Math.min(1, v)));
  return { x: clean(ux * k), y: clean(uy * k) };
}

/** Side of the small full-screen button shown during play on touch screens (CSS pixels). */
export const FULLSCREEN_BTN = 36;

/** Every box the touch layout uses: the frame and each control. */
export function layoutBoxes(l: TouchLayout): Box[] {
  const out: Box[] = [l.frame, circleBox(l.stick), circleBox(l.fire), ...l.keys];
  if (l.speed.kind === 'strip') out.push(...l.speed.digits);
  else out.push(l.speed.minus, l.speed.digit, l.speed.plus);
  return out;
}

/**
 * Where the small full-screen button goes during play: a free corner that covers neither the
 * frame nor a control. The top-left corner first (in the side layout that is the empty top of
 * the left column), then top-right, then the gap between the stick and FIRE at the bottom.
 */
export function fullscreenButtonBox(l: TouchLayout, W: number, H: number): Box {
  const s = FULLSCREEN_BTN;
  const p = PAD;
  const midX = (l.stick.cx + l.stick.r + l.fire.cx - l.fire.r) / 2;
  const candidates: Box[] = [
    { x: p, y: p, w: s, h: s },
    { x: W - p - s, y: p, w: s, h: s },
    { x: midX - s / 2, y: H - p - s, w: s, h: s },
    { x: p, y: H - p - s - 2 * l.stick.r - GAP, w: s, h: s },
  ];
  const boxes = layoutBoxes(l);
  const inside = (b: Box) => b.x >= 0 && b.y >= 0 && b.x + b.w <= W && b.y + b.h <= H;
  return candidates.find((c) => inside(c) && !boxes.some((b) => overlaps(c, b))) ?? candidates[1];
}
