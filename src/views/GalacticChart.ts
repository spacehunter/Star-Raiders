/**
 * Galactic Chart view (MANUAL_SPEC §8, §7, §5.9, §17.3, §17.4, §17.13, §18.1).
 *
 * The whole screen becomes the chart: the title on a black band, a blue field with a white
 * 16 × 8 grid and the ROM's chart symbols, two dots (your position and the hyperwarp
 * destination), and three footer lines:
 *
 *   WARP ENERGY:nnn0
 *   TARGETS:n  DC:PESCLR
 *   STAR DATE:00.00
 *
 * The chart is drawn on one canvas, only when something it shows has changed. The two dots are
 * the ROM's PLAYER3/4 markers (sim/chartCursor.ts): a 2 × 2 dot whose pixels are scrambled with
 * RANDOM every game loop, our position in a random colour each loop, the cursor in light pink $5E.
 * They are drawn on a second canvas on top, once per loop.
 */
import { drawText, GLYPH_COLUMNS, GLYPH_ROWS } from '../render/font';
import { atariColor, CHART_COLORS, ROM_RGB } from '../render/palette';
import { createRng, getSeed, type RandomFn } from '../core/rng';
import { ARRIVAL_MARKER_COLOR, markerLook, markerOrigin } from '../sim/chartCursor';
import type { ChartPoint } from '../sim/hyperwarp';
import { SUBSYSTEMS, SUBSYSTEM_LETTER, type DamageStatus, type SubsystemStatus } from '../rules/damage';
import { GALAXY_COLUMNS, GALAXY_ROWS, type SectorInfo, type SectorPos } from '../sim/galaxy';
import { onViewportChange } from '../ui/viewport';

/**
 * §17.4 chart symbol sprites, 8 × 8: the left column and bottom row are the grid lines,
 * so only rows 0–6 and columns 1–7 are the symbol.
 */
export const CHART_SYMBOLS = {
  patrol: [
    '#.......',
    '#.##....',
    '#..##...',
    '#.#####.',
    '#..##...',
    '#.##....',
    '#.......',
    '########',
  ],
  taskForce: [
    '#.......',
    '#...###.',
    '#.......',
    '#.###...',
    '#.......',
    '#..###..',
    '#.......',
    '########',
  ],
  fleet: [
    '#.......',
    '#..##...',
    '#.......',
    '#.##.##.',
    '#.......',
    '#...##..',
    '#.......',
    '########',
  ],
  starbase: [
    '#.......',
    '#.#.#.#.',
    '#..###..',
    '#.#####.',
    '#..###..',
    '#.#.#.#.',
    '#.......',
    '########',
  ],
} as const;

export type ChartSymbol = keyof typeof CHART_SYMBOLS;

/** §8 / §17.4: which symbol a sector shows. 1–2 ships share the patrol symbol. */
export function chartSymbol(s: Pick<SectorInfo, 'zylons' | 'starbase'>): ChartSymbol | null {
  if (s.starbase) return 'starbase';
  if (s.zylons >= 4) return 'fleet';
  if (s.zylons === 3) return 'taskForce';
  if (s.zylons > 0) return 'patrol';
  return null;
}

export interface ChartData {
  /** Text on the title band: GALACTIC CHART, or a title-line message. */
  title: string;
  /** Bumped by RadioFeed whenever the sector map it shows changes. */
  sectorsVersion: number;
  sectors: () => readonly SectorInfo[];
  player: SectorPos;
  cursor: SectorPos;
  /** WARPDEPRCOLUMN/ROW: our position in PM pixels (the PLAYER3 marker). */
  playerPoint?: ChartPoint;
  /** WARPARRVCOLUMN/ROW: the destination cursor in PM pixels (the PLAYER4 marker). */
  cursorPoint?: ChartPoint;
  /** WARP ENERGY in energy units (CALCWARP × 10). */
  warpEnergy: number;
  /** TARGETS: Zylons in the cursor sector. */
  targets: number;
  starDate: string;
  damage: DamageStatus;
  /** Bend 9: underline damaged and strike out destroyed DC letters, not only colour them. */
  dcMarks?: boolean;
}

/**
 * Bend 9 (colour-blind safe Damage Control): a damaged subsystem's letter is underlined and a
 * destroyed one struck through, on top of the ROM colours (§7, §17.3), when the setting is on.
 */
export function dcLetterMarks(status: SubsystemStatus, enabled: boolean): { underline: boolean; strike: boolean } {
  return { underline: enabled && status === 'damaged', strike: enabled && status === 'destroyed' };
}

/**
 * The mark's rectangle for one letter whose glyph starts at (x, y) with `px` per font pixel,
 * across the letter's whole 8-pixel cell: the underline one pixel below the glyph, the strike
 * through its middle row. Both are drawn in the grid's white, so the strike stays visible where it
 * crosses the letter's own middle bar (P E S R have one).
 */
export function dcMarkRect(kind: 'underline' | 'strike', x: number, y: number, px: number): [number, number, number, number] {
  const row = kind === 'underline' ? GLYPH_ROWS + 1 : 3;
  return [x, y + row * px, GLYPH_COLUMNS * px, px];
}

/** Footer line texts, exactly as drawn (§8). */
export function footerLines(d: Pick<ChartData, 'warpEnergy' | 'targets' | 'starDate'>): [string, string, string] {
  const warp = String(Math.max(0, Math.min(9999, Math.round(d.warpEnergy)))).padStart(4, '0');
  return [`WARP ENERGY:${warp}`, `TARGETS:${d.targets}  DC:PESCLR`, `STAR DATE:${d.starDate}`];
}

// Layout in logical pixels: one ROM pixel = 4 logical pixels; the screen is 640 × 440.
const W = 640;
const H = 440;
const U = 4; // ROM pixel
const CELL = 8 * U;
const BAND_H = 11 * U;
const TITLE_PX = U;
const GRID_X = (W - (GALAXY_COLUMNS * CELL + U)) / 2;
const GRID_Y = BAND_H + 4 * U;
const FOOTER_PX = 3;
const FOOTER_Y = GRID_Y + GALAXY_ROWS * CELL + 5 * U;
const FOOTER_PITCH = 8 * U;

/** The whole 2 × 2 marker dot. */
const FULL_DOT: Array<[number, number]> = [[0, 0], [1, 0], [0, 1], [1, 1]];

/** A sector's ROM start point inside it ($43, $47 → column 3, row 7) when only the sector is known. */
function centrePoint(s: SectorPos): ChartPoint {
  return { col: s.x * 8 + 3, row: s.y * 16 + 7 };
}

export class GalacticChart {
  private readonly root: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  /** The two markers, redrawn every game loop on top of the chart. */
  private readonly markerCanvas: HTMLCanvasElement;
  private readonly markerCtx: CanvasRenderingContext2D;
  /** RANDOM for the markers' sparkle: its own stream, so it never shifts the game's replay. */
  private readonly sparkle: RandomFn = createRng((getSeed() ^ 0x5eed) >>> 0);
  private markerKey = '';
  private isVisible = false;
  private lastKey = '';
  private last: ChartData | null = null;
  /** Number of times the chart was actually drawn (debug/evidence). */
  public renders = 0;
  private readonly unsubscribeViewport: () => void;

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'galactic-chart';
    Object.assign(this.root.style, {
      position: 'absolute', // inside #game-container, so it keeps clear of notches and browser bars
      // The touch controls (bend 1) set --play-* on the container to the part they leave free.
      left: 'var(--play-x, 0px)',
      top: 'var(--play-y, 0px)',
      width: 'var(--play-w, 100%)',
      height: 'var(--play-h, 100%)',
      // Above the panel's message overlay (1000): on the chart, messages use the title band.
      zIndex: '1100',
      display: 'none',
      background: CHART_COLORS.field,
    } satisfies Partial<CSSStyleDeclaration>);
    this.canvas = document.createElement('canvas');
    Object.assign(this.canvas.style, { width: '100%', height: '100%', display: 'block' });
    this.root.appendChild(this.canvas);
    this.markerCanvas = document.createElement('canvas');
    this.markerCanvas.className = 'galactic-chart-markers';
    Object.assign(this.markerCanvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block', pointerEvents: 'none' });
    this.root.appendChild(this.markerCanvas);
    container.appendChild(this.root);
    this.ctx = this.canvas.getContext('2d')!;
    this.markerCtx = this.markerCanvas.getContext('2d')!;
    this.unsubscribeViewport = onViewportChange(this.onResize);
  }

  public show(): void {
    this.isVisible = true;
    this.root.style.display = 'block';
    this.lastKey = ''; // force a draw at the new size
    this.markerKey = '';
  }

  public hide(): void {
    this.isVisible = false;
    this.root.style.display = 'none';
  }

  public get visible(): boolean {
    return this.isVisible;
  }

  /** Where the chart is drawn, in CSS pixels of the container, and its area's bottom (bend 5 subtitle). */
  public drawnBox(): { x: number; w: number; bottom: number; areaBottom: number } | null {
    if (!this.isVisible) return null;
    const w = this.root.clientWidth;
    const h = this.root.clientHeight;
    const f = Math.min(w / W, h / H);
    return {
      x: this.root.offsetLeft + (w - W * f) / 2,
      w: W * f,
      bottom: this.root.offsetTop + (h + H * f) / 2,
      areaBottom: this.root.offsetTop + h,
    };
  }

  /** Draw if visible and anything shown has changed. Returns true when it drew. */
  public render(d: ChartData): boolean {
    this.last = d;
    if (!this.isVisible) return false;
    const key = [
      d.title,
      d.sectorsVersion,
      d.player.x,
      d.player.y,
      d.cursor.x,
      d.cursor.y,
      d.warpEnergy,
      d.targets,
      d.starDate,
      SUBSYSTEMS.map((s) => d.damage[s]).join(),
      d.dcMarks ? 1 : 0,
      this.canvas.clientWidth,
      this.canvas.clientHeight,
    ].join('|');
    const mk = this.pointsKey(d);
    if (mk !== this.markerKey) this.drawMarkers(d);
    if (key === this.lastKey) return false;
    this.lastKey = key;
    this.draw(d);
    this.drawMarkers(d);
    this.renders++;
    return true;
  }

  /** Marker loops drawn so far (debug/evidence). */
  public markerLoops = 0;

  /**
   * One game loop of the markers (R: GAMELOOP steps 6 and 15): new RANDOM pixels and colours for
   * both dots, drawn at their last known points.
   */
  public markersLoop(): void {
    if (!this.isVisible || !this.last) return;
    this.markerLoops++;
    this.drawMarkers(this.last, true);
  }

  private pointsKey(d: ChartData): string {
    const p = d.playerPoint ?? centrePoint(d.player);
    const c = d.cursorPoint ?? centrePoint(d.cursor);
    return [p.col, p.row, c.col, c.row, this.markerCanvas.clientWidth, this.markerCanvas.clientHeight].join('|');
  }

  /** The two dots: our position (PLAYER3) and the destination cursor (PLAYER4), §8, §17.5. */
  private drawMarkers(d: ChartData, scramble = false): void {
    this.markerKey = this.pointsKey(d);
    const g = this.fit(this.markerCanvas);
    const ctx = this.markerCtx;
    ctx.clearRect(0, 0, this.markerCanvas.width, this.markerCanvas.height);
    const plot = (x: number, y: number, w: number, h: number) => {
      const x0 = Math.round(g.ox + x * g.f);
      const y0 = Math.round(g.oy + y * g.f);
      ctx.fillRect(x0, y0, Math.max(1, Math.round(g.ox + (x + w) * g.f) - x0), Math.max(1, Math.round(g.oy + (y + h) * g.f) - y0));
    };
    const markers: Array<[ChartPoint, number | undefined]> = [
      [d.playerPoint ?? centrePoint(d.player), undefined], // PLAYER3: random colour every loop
      [d.cursorPoint ?? centrePoint(d.cursor), ARRIVAL_MARKER_COLOR], // PLAYER4: COLPF3 = $5E
    ];
    for (const [p, fixed] of markers) {
      // Until the first loop (a fresh draw), show the whole dot.
      const look = scramble ? markerLook(() => Math.floor(this.sparkle() * 256), fixed) : { color: fixed ?? 0x0e, pixels: FULL_DOT };
      const o = markerOrigin(p);
      ctx.fillStyle = look.color === ARRIVAL_MARKER_COLOR ? ROM_RGB.$5E : atariColor(look.color);
      // One PM column is one chart ROM pixel (U); one single-line PM row is half of one.
      for (const [c, r] of look.pixels) plot(GRID_X + (o.col + c) * U, GRID_Y + ((o.row + r) * U) / 2, U, U / 2);
    }
  }

  /** Size a canvas to its box at the device pixel ratio; the chart's scale and offset in it. */
  private fit(canvas: HTMLCanvasElement): { f: number; ox: number; oy: number } {
    const dpr = window.devicePixelRatio || 1;
    const cw = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const ch = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    const f = Math.min(cw / W, ch / H);
    return { f, ox: (cw - W * f) / 2, oy: (ch - H * f) / 2 };
  }

  private onResize = (): void => {
    this.lastKey = '';
    if (this.last) this.render(this.last);
  };

  private draw(d: ChartData): void {
    const { f, ox, oy } = this.fit(this.canvas);
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const ctx = this.ctx;
    const plot = (x: number, y: number, w: number, h: number) => {
      const x0 = Math.round(ox + x * f);
      const y0 = Math.round(oy + y * f);
      ctx.fillRect(x0, y0, Math.round(ox + (x + w) * f) - x0, Math.round(oy + (y + h) * f) - y0);
    };

    // Field: blue, or yellow when the shields are damaged or destroyed (§5.9)
    const shieldsHurt = d.damage.shields !== 'ok';
    const field = shieldsHurt ? CHART_COLORS.fieldShieldsDamaged : CHART_COLORS.field;
    this.root.style.background = field;
    ctx.fillStyle = field;
    ctx.fillRect(0, 0, cw, ch);

    // Title band, black, reaching the top of the screen
    ctx.fillStyle = CHART_COLORS.titleBand;
    ctx.fillRect(0, 0, cw, Math.round(oy + BAND_H * f));
    ctx.fillStyle = CHART_COLORS.title;
    const title = d.title.slice(0, 20);
    const tw = title.length * GLYPH_COLUMNS * TITLE_PX;
    drawText(plot, title, (W - tw) / 2, (BAND_H - GLYPH_ROWS * TITLE_PX) / 2, TITLE_PX);

    // Grid: left column and bottom row of every cell, plus the top and right borders
    ctx.fillStyle = CHART_COLORS.grid;
    const gw = GALAXY_COLUMNS * CELL;
    const gh = GALAXY_ROWS * CELL;
    plot(GRID_X, GRID_Y - U, gw + U, U);
    for (let r = 0; r < GALAXY_ROWS; r++) plot(GRID_X, GRID_Y + r * CELL + 7 * U, gw + U, U);
    for (let c = 0; c <= GALAXY_COLUMNS; c++) plot(GRID_X + c * CELL, GRID_Y - U, U, gh + U);

    // Symbols
    ctx.fillStyle = CHART_COLORS.symbol;
    for (const s of d.sectors()) {
      const sym = chartSymbol(s);
      if (!sym) continue;
      const rows = CHART_SYMBOLS[sym];
      const cx = GRID_X + s.x * CELL;
      const cy = GRID_Y + s.y * CELL;
      for (let r = 0; r < 7; r++) {
        for (let c = 1; c < 8; c++) if (rows[r][c] === '#') plot(cx + c * U, cy + r * U, U, U);
      }
    }

    // The two dots (present position and hyperwarp destination, §8) are on the marker canvas.

    // Footer (§8, colours §17.3 / §17.13)
    const [l1, l2, l3] = footerLines(d);
    const cwid = GLYPH_COLUMNS * FOOTER_PX;
    const line = (text: string, row: number, color: string, at = 0, centreOn = text) => {
      const x = (W - centreOn.length * cwid) / 2 + at * cwid;
      ctx.fillStyle = color;
      drawText(plot, text, x, FOOTER_Y + row * FOOTER_PITCH, FOOTER_PX);
    };
    line(l1, 0, CHART_COLORS.warpEnergy);
    const targets = l2.slice(0, l2.indexOf('DC:'));
    line(targets.trimEnd(), 1, CHART_COLORS.targets, 0, l2);
    const dcAt = l2.indexOf('DC:');
    line('DC:', 1, CHART_COLORS.dcLabel, dcAt, l2);
    SUBSYSTEMS.forEach((sys, i) => {
      const st = d.damage[sys];
      const color = st === 'ok' ? CHART_COLORS.dcOk : st === 'damaged' ? CHART_COLORS.dcDamaged : CHART_COLORS.dcDestroyed;
      line(SUBSYSTEM_LETTER[sys], 1, color, dcAt + 3 + i, l2);
      const marks = dcLetterMarks(st, !!d.dcMarks);
      const lx = (W - l2.length * cwid) / 2 + (dcAt + 3 + i) * cwid;
      const ly = FOOTER_Y + 1 * FOOTER_PITCH;
      ctx.fillStyle = CHART_COLORS.grid;
      if (marks.underline) plot(...dcMarkRect('underline', lx, ly, FOOTER_PX));
      if (marks.strike) plot(...dcMarkRect('strike', lx, ly, FOOTER_PX));
    });
    line(l3, 2, CHART_COLORS.starDate);
  }

  public dispose(): void {
    this.unsubscribeViewport();
    this.root.remove();
  }
}
