import { describe, expect, it } from 'vitest';
import { PLAYFIELD_H } from '../render/projection';
import {
  LINE_PAUSE_LOOPS,
  LOOPS_PER_CHAR,
  SCROLL_LOOPS,
  TELETYPE_COLUMNS,
  TELETYPE_ROWS,
  Teletype,
  lineText,
  type TeletypeEvent,
  type TeletypeLine,
} from './teletype';

const L = (t: string): TeletypeLine => [[t, '#fff']];
const lines = ['STAR FLEET TO', 'STAR CRUISER 7', 'MISSION COMPLETE', 'NEW RANK IS:', 'ROOKIE CLASS 5', 'CONGRATULATIONS'].map(L);

function run(t: Teletype, loops: number): TeletypeEvent[] {
  const out: TeletypeEvent[] = [];
  for (let i = 0; i < loops; i++) t.loop(out);
  return out;
}

describe('bend 6 debrief teletype', () => {
  it('prints one character at a time, left to right, at 30 characters a second', () => {
    const t = new Teletype(lines);
    expect(60 / LOOPS_PER_CHAR).toBeGreaterThanOrEqual(25);
    expect(60 / LOOPS_PER_CHAR).toBeLessThanOrEqual(35);
    const ev = run(t, 1);
    expect(ev).toEqual([{ type: 'key', ch: 'S' }]);
    expect(t.view().lines[0].shown).toBe(1);
    run(t, LOOPS_PER_CHAR);
    expect(t.view().lines[0].shown).toBe(2);
  });

  it('a key event for every character, spaces included (the synth keeps spaces silent), and a return per line', () => {
    const t = new Teletype(lines);
    const ev = run(t, 2000);
    const keys = ev.filter((e) => e.type === 'key').map((e) => (e as { ch: string }).ch).join('');
    expect(keys).toBe(lines.map(lineText).join(''));
    expect(ev.filter((e) => e.type === 'return')).toHaveLength(lines.length);
    expect(t.done).toBe(true);
  });

  it('deltaTime drives it in whole 1/60 s loops (the capture steps it)', () => {
    const a = new Teletype(lines);
    const b = new Teletype(lines);
    for (let i = 0; i < 90; i++) a.advance(1 / 60);
    run(b, 90);
    expect(a.view()).toEqual(b.view());
  });

  it('never more than four lines, never below the middle of the screen; the oldest fades while the block scrolls', () => {
    const t = new Teletype(lines);
    let sawFade = false;
    for (let i = 0; i < 2000; i++) {
      t.loop();
      const v = t.view();
      expect(v.lines.length).toBeLessThanOrEqual(TELETYPE_ROWS);
      const visible = v.lines.filter((l) => l.fade > 0);
      expect(visible.length).toBeLessThanOrEqual(TELETYPE_ROWS);
      for (const l of v.lines) {
        expect(l.row + 4).toBeLessThanOrEqual(PLAYFIELD_H / 2);
        expect(l.row * 2).toBe(Math.round(l.row * 2)); // whole scanlines
      }
      if (v.lines.some((l) => l.fade > 0 && l.fade < 1)) {
        sawFade = true;
        expect(v.lines[0].fade).toBeLessThan(1);
      }
    }
    expect(sawFade).toBe(true);
    expect(Teletype.bottomRow).toBeLessThanOrEqual(PLAYFIELD_H / 2);
  });

  it('the fifth line waits for the scroll; then the oldest line is gone', () => {
    const t = new Teletype(lines);
    while (t.currentLine < 4) t.loop();
    expect(t.view().lines.map((l) => lineText(l.spans))[0]).toBe('STAR FLEET TO');
    run(t, SCROLL_LOOPS);
    const v = t.view();
    expect(v.lines.map((l) => lineText(l.spans))).toEqual(['STAR CRUISER 7', 'MISSION COMPLETE', 'NEW RANK IS:', 'ROOKIE CLASS 5']);
    expect(v.lines[3].shown).toBe(0);
  });

  it('a press finishes the line at once; a second press prints the rest; then a press asks to leave', () => {
    const t = new Teletype(lines);
    run(t, 3);
    const ev: TeletypeEvent[] = [];
    expect(t.press(ev)).toBe('line');
    expect(ev).toEqual([{ type: 'return' }]);
    expect(t.view().lines[0].shown).toBe('STAR FLEET TO'.length);
    expect(t.press()).toBe('skip');
    expect(t.done).toBe(true);
    const v = t.view();
    expect(v.lines.map((l) => lineText(l.spans).slice(0, l.shown))).toEqual(lines.slice(-4).map(lineText));
    expect(t.press()).toBe('exit');
  });

  it('waits a short pause between lines', () => {
    const t = new Teletype(lines);
    const n = 'STAR FLEET TO'.length;
    run(t, 1 + (n - 1) * LOOPS_PER_CHAR);
    expect(t.currentLine).toBe(0);
    run(t, LINE_PAUSE_LOOPS - 1);
    expect(t.currentLine).toBe(0);
    run(t, 1);
    expect(t.currentLine).toBe(1);
  });

  it('cuts lines at 20 columns; a blinking block cursor follows the text', () => {
    const t = new Teletype([L('X'.repeat(30))]);
    expect(lineText(t.lines[0])).toHaveLength(TELETYPE_COLUMNS);
    const u = new Teletype(lines);
    run(u, 1);
    expect(u.view().cursor).toEqual({ col: 1, row: u.view().lines[0].row });
    u.skipToEnd();
    const on = new Set<boolean>();
    for (let i = 0; i < 40; i++) {
      u.loop();
      on.add(u.view().cursor !== null);
    }
    expect([...on].sort()).toEqual([false, true]);
  });
});
