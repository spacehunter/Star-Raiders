/**
 * Part 4 bend 6: the end-of-mission debrief as a 1970s teletype (MANUAL_SPEC §14, §17.10 for its
 * words and numbers). The reply prints left to right one character at a time in the title line's
 * ROM font (GRAPHICS 1, 20 columns), like a terminal answering its crew: at most four lines show,
 * near the top of the screen; when a fifth line starts the block scrolls up a scanline at a time
 * and the oldest line fades out through the palette's luminances.
 *
 * Pure model, no DOM and no audio: Game.ts drives it with the frame's deltaTime (counted in 1/60 s
 * loops, so the capture's frozen clock and __sr.step() reach it), plays the sounds it reports and
 * hands its view() to the renderer.
 */
import { LOOP_HZ } from '../rules/timing';

/** One run of text in one colour (GRAPHICS 1 picks a playfield colour per character). */
export type TeletypeSpan = readonly [text: string, color: string];
export type TeletypeLine = readonly TeletypeSpan[];

/** Columns per line: one GRAPHICS 1 row is 20 characters across the 160-colour-clock frame. */
export const TELETYPE_COLUMNS = 20;
/** Lines on screen at once. */
export const TELETYPE_ROWS = 4;
/** Top playfield row of the first line: the title line's own text row (Renderer TITLE_ZONE). */
export const TELETYPE_TOP_ROW = 8;
/** Playfield rows from one line to the next: 8 scanlines of text and 4 blank (2-scanline rows). */
export const TELETYPE_PITCH = 6;
/** Loops per character: 2 → 30 characters a second. */
export const LOOPS_PER_CHAR = 2;
/** Loops of quiet after a line before the next starts. */
export const LINE_PAUSE_LOOPS = 24;
/** Loops the block takes to scroll up one line (one scanline every 1.5 loops). */
export const SCROLL_LOOPS = 18;
/** Cursor blink: loops on, then the same off. */
export const CURSOR_BLINK_LOOPS = 16;

export type TeletypeEvent = { type: 'key'; ch: string } | { type: 'return' };

/** What a press did: finished the line, skipped to the end, or (all printed) asks to leave. */
export type TeletypePress = 'line' | 'skip' | 'exit';

export interface TeletypeViewLine {
  spans: TeletypeLine;
  /** Characters printed so far. */
  shown: number;
  /** Top of the line in playfield rows (whole scanlines: multiples of 0.5). */
  row: number;
  /** 1 = full colour; lower while the line fades out (the renderer steps the luminance). */
  fade: number;
}

export interface TeletypeView {
  lines: TeletypeViewLine[];
  /** The block cursor (column and top row), or null while it is blinked off. */
  cursor: { col: number; row: number } | null;
  done: boolean;
}

export const lineText = (line: TeletypeLine): string => line.map(([t]) => t).join('');

type State = 'scroll' | 'type' | 'pause' | 'done';

export class Teletype {
  readonly lines: readonly TeletypeLine[];
  /** Index of the line printing (or about to). */
  private cur = 0;
  private typed = 0;
  private state: State;
  /** Loops left in a pause or scroll; loops to the next character while typing. */
  private wait = 0;
  private carry = 0;
  /** Loops since the start (cursor blink). */
  private clock = 0;

  constructor(lines: readonly TeletypeLine[]) {
    this.lines = lines.map((l) => clip(l));
    this.state = this.lines.length ? 'type' : 'done';
  }

  get done(): boolean {
    return this.state === 'done';
  }

  /** Loops run since it started. */
  get loops(): number {
    return this.clock;
  }

  /** Index of the line printing now (for tests and the debug hook). */
  get currentLine(): number {
    return this.cur;
  }

  /** Run whole loops for deltaTime seconds; the sounds to play, in order. */
  advance(deltaTime: number): TeletypeEvent[] {
    this.carry += deltaTime * LOOP_HZ + 1e-6;
    const n = Math.floor(this.carry);
    this.carry -= n;
    const out: TeletypeEvent[] = [];
    for (let i = 0; i < n; i++) this.loop(out);
    return out;
  }

  /** One 1/60 s loop. */
  loop(out: TeletypeEvent[] = []): TeletypeEvent[] {
    this.clock++;
    switch (this.state) {
      case 'type': {
        if (--this.wait > 0) break;
        const text = lineText(this.lines[this.cur]);
        if (this.typed < text.length) {
          out.push({ type: 'key', ch: text[this.typed] });
          this.typed++;
          this.wait = LOOPS_PER_CHAR;
        }
        if (this.typed >= text.length) this.endLine(out);
        break;
      }
      case 'pause':
        if (--this.wait <= 0) this.nextLine();
        break;
      case 'scroll':
        if (--this.wait <= 0) {
          this.state = 'type';
          this.wait = 0;
        }
        break;
      case 'done':
        break;
    }
    return out;
  }

  /** A key or tap: finish the line now; a second press prints the rest at once; then leave. */
  press(out: TeletypeEvent[] = []): TeletypePress {
    if (this.state === 'done') return 'exit';
    if (this.state === 'type' && this.typed > 0) {
      this.typed = lineText(this.lines[this.cur]).length;
      this.endLine(out);
      return 'line';
    }
    this.skipToEnd(out);
    return 'skip';
  }

  /** Print everything at once (the last four lines stay up). */
  skipToEnd(out: TeletypeEvent[] = []): void {
    if (this.state === 'done') return;
    this.cur = this.lines.length - 1;
    this.typed = lineText(this.lines[this.cur]).length;
    this.state = 'done';
    out.push({ type: 'return' });
  }

  private endLine(out: TeletypeEvent[]): void {
    out.push({ type: 'return' });
    if (this.cur >= this.lines.length - 1) {
      this.state = 'done';
      return;
    }
    this.state = 'pause';
    this.wait = LINE_PAUSE_LOOPS;
  }

  private nextLine(): void {
    this.cur++;
    this.typed = 0;
    this.wait = 0;
    // A fifth line: scroll the block up first, the oldest line fading away.
    if (this.cur >= TELETYPE_ROWS) {
      this.state = 'scroll';
      this.wait = SCROLL_LOOPS;
    } else this.state = 'type';
  }

  view(): TeletypeView {
    const lines: TeletypeViewLine[] = [];
    const scrolling = this.state === 'scroll';
    // While scrolling, the four lines above the new one move up; the new one is not shown yet.
    const last = scrolling ? this.cur - 1 : this.cur;
    const first = Math.max(0, last - (TELETYPE_ROWS - 1));
    // Progress 0 → 1 of the scroll, in whole scanlines (pitch is 2·PITCH scanlines).
    const p = scrolling ? (SCROLL_LOOPS - this.wait) / SCROLL_LOOPS : 0;
    const scanlines = Math.floor(p * 2 * TELETYPE_PITCH);
    const shift = scrolling ? scanlines / 2 : 0;
    for (let i = first; i <= last; i++) {
      const slot = i - first;
      const text = lineText(this.lines[i]);
      lines.push({
        spans: this.lines[i],
        shown: i === this.cur && !scrolling ? this.typed : text.length,
        row: TELETYPE_TOP_ROW + slot * TELETYPE_PITCH - shift,
        fade: scrolling && slot === 0 ? Math.max(0, 1 - p) : 1,
      });
    }
    // The block cursor sits after the last printed character, steady while printing, blinking
    // while it waits; a full 20-column line has no room for it.
    const blinkOn = Math.floor(this.clock / CURSOR_BLINK_LOOPS) % 2 === 0;
    let cursor: TeletypeView['cursor'] = null;
    if (!scrolling && (blinkOn || this.state === 'type') && this.typed < TELETYPE_COLUMNS) {
      cursor = { col: this.typed, row: TELETYPE_TOP_ROW + (this.cur - first) * TELETYPE_PITCH };
    }
    return { lines, cursor, done: this.state === 'done' };
  }

  /** Lowest playfield row any line can reach (the bottom of the fourth line). */
  static get bottomRow(): number {
    return TELETYPE_TOP_ROW + (TELETYPE_ROWS - 1) * TELETYPE_PITCH + 4;
  }
}

/** Cut a line to the 20 columns. */
function clip(line: TeletypeLine): TeletypeLine {
  const out: TeletypeSpan[] = [];
  let n = 0;
  for (const [t, c] of line) {
    if (n >= TELETYPE_COLUMNS) break;
    const part = t.slice(0, TELETYPE_COLUMNS - n);
    out.push([part, c]);
    n += part.length;
  }
  return out;
}
