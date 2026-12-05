/**
 * The small full-screen button (a modern bend, see fullscreen.ts): four corner marks drawn like a
 * character of the game's 8×8 font, in the palette's mint ($B8). It shows on the title (at the
 * right end of the black panel band, next to SELECT and START, and it never fades) and, on touch
 * screens, in a free corner during play. Outward corners: go full screen; inward: leave it.
 */
import { ROM_RGB } from '../render/palette';
import { fullscreenOffered, isFullscreen, onFullscreenChange, toggleFullscreen } from './fullscreen';
import { pixelButton } from './pixelText';
import type { Box } from './touchLayout';
import { onViewportChange } from './viewport';

/** Outward corners: enter full screen. */
export const ENTER_GLYPH = ['###..###', '#......#', '#......#', '........', '........', '#......#', '#......#', '###..###'];
/** Inward corners: leave full screen. */
export const EXIT_GLYPH = ['..#..#..', '..#..#..', '###..###', '........', '........', '###..###', '..#..#..', '..#..#..'];

/** The glyph and spoken label for the current state. */
export function fullscreenButtonFace(on: boolean): { glyph: readonly string[]; label: string } {
  return on ? { glyph: EXIT_GLYPH, label: 'EXIT FULL SCREEN' } : { glyph: ENTER_GLYPH, label: 'FULL SCREEN' };
}

function glyphCanvas(glyph: readonly string[], color: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.className = 'pixel-text';
  c.width = 8;
  c.height = 8;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = color;
  glyph.forEach((row, y) => [...row].forEach((ch, x) => ch === '#' && ctx.fillRect(x, y, 1, 1)));
  return c;
}

/** Where the button sits now (CSS pixels in the game container) and its glyph size; null: hidden. */
export type FullscreenPlacement = { box: Box; glyph: { w: number; h: number } } | null;

export class FullscreenButton {
  private readonly btn: HTMLButtonElement;
  private readonly place: () => FullscreenPlacement;
  private readonly unsubscribe: Array<() => void>;
  private shownOn: boolean | null = null;
  private placedKey = '';

  constructor(container: HTMLElement, place: () => FullscreenPlacement) {
    this.place = place;
    this.btn = pixelButton('FULL SCREEN', ROM_RGB.$B8, () => void toggleFullscreen(), 'fs-btn', glyphCanvas(ENTER_GLYPH, ROM_RGB.$B8));
    this.btn.hidden = true;
    container.appendChild(this.btn);
    this.unsubscribe = [onViewportChange(() => this.sync()), onFullscreenChange(() => this.sync())];
  }

  get visible(): boolean {
    return !this.btn.hidden;
  }

  /** Show, hide, move and redraw the button for the current mode, size and full-screen state. */
  sync(): void {
    const p = fullscreenOffered() ? this.place() : null;
    this.btn.hidden = p === null;
    if (!p) return;
    const on = isFullscreen();
    const canvas = this.btn.firstElementChild as HTMLCanvasElement;
    if (on !== this.shownOn) {
      this.shownOn = on;
      const face = fullscreenButtonFace(on);
      const fresh = glyphCanvas(face.glyph, ROM_RGB.$B8);
      canvas.replaceWith(fresh);
      this.btn.setAttribute('aria-label', face.label);
      this.btn.dataset.label = face.label;
      this.btn.dataset.on = String(on);
    }
    const key = `${on} ${p.box.x} ${p.box.y} ${p.box.w} ${p.box.h} ${p.glyph.w}x${p.glyph.h}`;
    if (key === this.placedKey) return;
    this.placedKey = key;
    const c = this.btn.firstElementChild as HTMLCanvasElement;
    c.style.width = `${p.glyph.w}px`;
    c.style.height = `${p.glyph.h}px`;
    const s = this.btn.style;
    s.left = `${p.box.x}px`;
    s.top = `${p.box.y}px`;
    s.width = `${p.box.w}px`;
    s.height = `${p.box.h}px`;
  }

  dispose(): void {
    for (const u of this.unsubscribe) u();
    this.btn.remove();
  }
}
