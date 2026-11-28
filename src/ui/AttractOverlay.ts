/**
 * The console in attract mode (MANUAL_SPEC §3, §17.11). The original booted straight into the
 * demo flight with only the title line (`NOVICE MISSION`, `STAR RAIDERS`, `COPYRIGHT ATARI 1979`);
 * you had to know the 800's SELECT and START keys. The one modern bend is a small, quiet
 * `SELECT  START` pair on the black band where the control panel sits during a mission, in the
 * title line's ROM font and the game's palette, so touch screens can start a game. It fades
 * away after a few seconds and comes back on any tap, mouse move or key. The level shows only through the title
 * line; the look/control settings live in the pause menu.
 */
import { frameRect, PLAYFIELD_ROWS_FOR_OVERLAY } from './layout';
import { ROM_RGB } from '../render/palette';
import { PANEL_LINES } from '../render/Renderer';
import { pixelButton, romTextCanvas } from './pixelText';

export interface ConsoleActions {
  select(): void;
  start(): void;
}

/** Seconds the control stays up after the last tap, mouse move or key. */
export const CONSOLE_FADE_AFTER_MS = 6000;

export class AttractOverlay {
  private readonly root: HTMLDivElement;
  private readonly container: HTMLElement;
  private readonly select: HTMLButtonElement;
  private readonly start: HTMLButtonElement;
  private fadeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(container: HTMLElement, actions: ConsoleActions) {
    this.container = container;
    this.root = document.createElement('div');
    this.root.className = 'attract-console';
    this.root.hidden = true;
    this.select = pixelButton('SELECT', ROM_RGB.$A6, () => actions.select(), 'select-btn', romTextCanvas('SELECT', ROM_RGB.$A6));
    this.start = pixelButton('START', ROM_RGB.$A6, () => actions.start(), 'start-btn', romTextCanvas('START', ROM_RGB.$A6));
    this.root.append(this.select, this.start);
    container.appendChild(this.root);
    window.addEventListener('resize', this.layout);
    // Any sign of a player brings the control back. Capture phase, so a tap on a faded button
    // only wakes it (the click is swallowed below) instead of starting a game unseen.
    window.addEventListener('pointerdown', this.onPointerDown, true);
    window.addEventListener('pointermove', this.onPointerMove, true);
    window.addEventListener('keydown', this.wake, true);
    this.root.addEventListener('click', this.swallowWhileFaded, true);
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  /** Whether the SELECT/START control is showing (false once it has faded). */
  get awake(): boolean {
    return this.visible && !this.root.classList.contains('faded');
  }

  show(): void {
    const wasHidden = this.root.hidden;
    this.root.hidden = false;
    this.layout();
    if (wasHidden) this.wake();
  }

  hide(): void {
    this.root.hidden = true;
    this.root.classList.remove('faded');
    delete this.root.dataset.wokeBy;
    this.clearTimer();
  }

  private wake = (): void => {
    if (this.root.hidden) return;
    this.root.classList.remove('faded');
    this.clearTimer();
    this.fadeTimer = setTimeout(() => {
      this.root.classList.add('faded');
      this.fadeTimer = null;
    }, CONSOLE_FADE_AFTER_MS);
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (!this.awake && e.target instanceof Node && this.root.contains(e.target)) this.root.dataset.wokeBy = 'tap';
    this.wake();
  };

  private onPointerMove = (e: PointerEvent): void => {
    // Touch "moves" are part of a tap; only a real mouse or pen hover wakes it.
    if (e.pointerType !== 'touch') this.wake();
  };

  private swallowWhileFaded = (e: MouseEvent): void => {
    if (this.root.dataset.wokeBy === 'tap') {
      delete this.root.dataset.wokeBy;
      e.stopPropagation();
      e.preventDefault();
    }
  };

  private clearTimer(): void {
    if (this.fadeTimer !== null) clearTimeout(this.fadeTimer);
    this.fadeTimer = null;
  }

  /** Sit on the black band below the playfield (where the panel is in a mission), in CSS pixels. */
  private layout = (): void => {
    if (this.root.hidden) return;
    const r = frameRect(this.container.clientWidth, this.container.clientHeight);
    this.root.style.left = `${r.x}px`;
    this.root.style.width = `${r.w}px`;
    this.root.style.top = `${r.y + PLAYFIELD_ROWS_FOR_OVERLAY * r.k}px`;
    this.root.style.height = `${PANEL_LINES * r.k}px`;
    // The labels are title-line text (GRAPHICS 1): one colour clock wide, one scanline tall.
    for (const btn of [this.select, this.start]) {
      const c = btn.firstElementChild as HTMLCanvasElement;
      c.style.width = `${c.width * r.k}px`;
      c.style.height = `${(c.height * r.k) / 2}px`;
    }
    this.root.style.setProperty('--k', `${r.k}px`);
  };

  dispose(): void {
    this.clearTimer();
    window.removeEventListener('resize', this.layout);
    window.removeEventListener('pointerdown', this.onPointerDown, true);
    window.removeEventListener('pointermove', this.onPointerMove, true);
    window.removeEventListener('keydown', this.wake, true);
    this.root.remove();
  }
}
