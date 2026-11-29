/**
 * On-screen controls for touch screens (OVERHAUL_PLAN Part 4 bend 1; MANUAL_SPEC §4, §5).
 *
 * A virtual stick (eight directions like the 800's joystick; the Aft view reverses it on screen
 * in the game itself, as with the real stick), a FIRE button, the ten command keys F A G L C S T
 * M H P with the manual's letters, and the engine speed (a 0–9 strip, or − digit + where room is
 * short). They send exactly what the keys send. They appear only on touch screens (or after the
 * first touch), only during a mission, and sit beside or under the frame (ui/touchLayout.ts), so
 * the playfield and the panel readouts are never covered.
 */
import type { Action } from '../input/Input';
import type { Stick } from '../sim/motion';
import { getSettings, onSettingsChange } from '../core/settings';
import { FRAME_W, frameHeight, setFrameOverride, type FrameRect } from '../render/Renderer';
import { ROM_RGB } from '../render/palette';
import { textCanvas } from './pixelText';
import { notifyViewportChange, onViewportChange } from './viewport';
import { stickFromOffset, stickVector, TOUCH_KEYS, touchLayout, type Box, type Circle, type TouchLayout } from './touchLayout';

export interface TouchHost {
  /** A mission screen is up (playing, paused or in its end sequence): make room for the controls. */
  layoutWanted(): boolean;
  /** The controls can be used now (a mission running, not paused, not ending). */
  controlsLive(): boolean;
  press(action: Action): void;
  /** The digital stick, and the analogue push the Galactic Chart cursor uses (−1..+1 per axis). */
  stick(s: Stick, analog: { x: number; y: number }): void;
  /** The engine speed key (0–9) chosen now. */
  speed(): number;
}

/** Touch screens: a coarse pointer, or a touch seen this session. */
let touchSeen = false;
function touchScreen(): boolean {
  return touchSeen || (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);
}

/** Whether the controls are wanted at all under the current settings and device. */
export function touchControlsEnabled(): boolean {
  const t = getSettings().touch;
  return t === 'on' || (t === 'auto' && touchScreen());
}

function label(text: string, color: string, glyphPx: number): HTMLCanvasElement {
  const c = textCanvas([[[text, color]]]);
  const s = Math.max(1, glyphPx / 7);
  c.style.width = `${c.width * s}px`;
  c.style.height = `${c.height * s}px`;
  return c;
}

function place(el: HTMLElement, b: Box): void {
  el.style.left = `${b.x}px`;
  el.style.top = `${b.y}px`;
  el.style.width = `${b.w}px`;
  el.style.height = `${b.h}px`;
}

function placeCircle(el: HTMLElement, c: Circle): void {
  place(el, { x: c.cx - c.r, y: c.cy - c.r, w: 2 * c.r, h: 2 * c.r });
}

export class TouchControls {
  private readonly container: HTMLElement;
  private readonly host: TouchHost;
  private readonly root: HTMLDivElement;
  private layout: TouchLayout | null = null;
  private layoutKey = '';
  private active = false;
  private shownSpeed = -1;
  private stickPointer: number | null = null;
  private stickEl: HTMLDivElement | null = null;
  private knobEl: HTMLDivElement | null = null;
  private digitEls: HTMLElement[] = [];
  private stepDigit: HTMLElement | null = null;
  private readonly unsubscribe: () => void;
  private readonly unsubscribeViewport: () => void;

  constructor(container: HTMLElement, host: TouchHost) {
    this.container = container;
    this.host = host;
    this.root = document.createElement('div');
    this.root.className = 'touch-controls';
    this.root.hidden = true;
    container.appendChild(this.root);
    window.addEventListener('pointerdown', this.onAnyPointer, true);
    this.unsubscribeViewport = onViewportChange(this.onResize);
    this.unsubscribe = onSettingsChange(() => this.sync());
  }

  /** The layout now (null when the controls are off). For tests and the debug hook. */
  get current(): TouchLayout | null {
    return this.active ? this.layout : null;
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  private onAnyPointer = (e: PointerEvent): void => {
    if (e.pointerType === 'touch' && !touchSeen) {
      touchSeen = true;
      this.sync();
    }
  };

  private onResize = (): void => {
    if (this.active) this.build(false);
  };

  /** Call every game update (and on any change): shows, hides and refreshes the controls. */
  sync(): void {
    const want = touchControlsEnabled() && this.host.layoutWanted();
    if (want !== this.active) {
      this.active = want;
      if (want) {
        setFrameOverride(this.frameFor);
        this.build(true);
      } else {
        this.releaseStick();
        setFrameOverride(null);
        this.root.hidden = true;
        this.root.replaceChildren();
        this.layoutKey = '';
        for (const v of ['--play-x', '--play-y', '--play-w', '--play-h']) this.container.style.removeProperty(v);
        notifyViewportChange();
      }
    }
    if (!this.active) return;
    const live = this.host.controlsLive();
    if (!live) this.releaseStick();
    this.root.hidden = !live;
    this.showSpeed(this.host.speed());
  }

  /** The renderer's frame (device pixels) under the touch layout. */
  private frameFor = (viewW: number, viewH: number): FrameRect | null => {
    const dpr = window.devicePixelRatio || 1;
    const l = touchLayout(viewW / dpr, viewH / dpr, dpr);
    const f = l.frame;
    return { x: Math.round(f.x * dpr), y: Math.round(f.y * dpr), w: FRAME_W * f.k, h: frameHeight(f.k), k: f.k };
  };

  private build(notify: boolean): void {
    const W = this.container.clientWidth;
    const H = this.container.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    const key = `${W}x${H}@${dpr}`;
    if (key === this.layoutKey) return;
    this.layoutKey = key;
    const l = touchLayout(W, H, dpr);
    this.layout = l;
    const pa = l.playArea;
    this.container.style.setProperty('--play-x', `${pa.x}px`);
    this.container.style.setProperty('--play-y', `${pa.y}px`);
    this.container.style.setProperty('--play-w', `${pa.w}px`);
    this.container.style.setProperty('--play-h', `${pa.h}px`);
    this.releaseStick();
    this.root.replaceChildren();
    this.root.dataset.mode = l.mode;
    this.digitEls = [];
    this.stepDigit = null;
    this.shownSpeed = -1;

    const btnPx = l.keys[0].w;
    const glyph = Math.max(7, Math.round((btnPx * 0.42) / 7) * 7);
    TOUCH_KEYS.forEach((k, i) => {
      const el = this.button(`tc-key tc-key-${k.label}`, k.label, () => this.host.press(k.action));
      el.appendChild(label(k.label, ROM_RGB.$B8, glyph));
      place(el, l.keys[i]);
      this.root.appendChild(el);
    });

    if (l.speed.kind === 'strip') {
      l.speed.digits.forEach((b, d) => {
        const el = this.button('tc-speed', `SPEED ${d}`, () => this.host.press(`SPEED_${d as 0}`));
        el.dataset.digit = String(d);
        el.appendChild(label(String(d), ROM_RGB.$FC, glyph));
        place(el, b);
        this.root.appendChild(el);
        this.digitEls.push(el);
      });
    } else {
      const sp = l.speed;
      const minus = this.button('tc-speed tc-minus', 'SLOWER', () => this.host.press(`SPEED_${Math.max(0, this.host.speed() - 1) as 0}`));
      minus.appendChild(label('-', ROM_RGB.$FC, glyph));
      place(minus, sp.minus);
      const plus = this.button('tc-speed tc-plus', 'FASTER', () => this.host.press(`SPEED_${Math.min(9, this.host.speed() + 1) as 0}`));
      plus.appendChild(label('+', ROM_RGB.$FC, glyph));
      place(plus, sp.plus);
      const digit = document.createElement('div');
      digit.className = 'tc-digit';
      place(digit, sp.digit);
      this.root.append(minus, digit, plus);
      this.stepDigit = digit;
    }

    const fire = this.button('tc-fire', 'FIRE', () => this.host.press('FIRE'));
    fire.appendChild(label('FIRE', ROM_RGB.$FC, Math.max(7, Math.round((l.fire.r * 0.32) / 7) * 7)));
    placeCircle(fire, l.fire);
    this.root.appendChild(fire);

    const stick = document.createElement('div');
    stick.className = 'tc-stick';
    stick.setAttribute('aria-label', 'STICK');
    placeCircle(stick, l.stick);
    const knob = document.createElement('div');
    knob.className = 'tc-knob';
    const kr = l.stick.r * 0.42;
    place(knob, { x: l.stick.r - kr, y: l.stick.r - kr, w: 2 * kr, h: 2 * kr });
    stick.appendChild(knob);
    stick.addEventListener('pointerdown', this.onStickDown);
    stick.addEventListener('pointermove', this.onStickMove);
    stick.addEventListener('pointerup', this.onStickUp);
    stick.addEventListener('pointercancel', this.onStickUp);
    stick.addEventListener('lostpointercapture', this.onStickUp);
    this.root.appendChild(stick);
    this.stickEl = stick;
    this.knobEl = knob;

    this.showSpeed(this.host.speed());
    // The frame and the chart moved: let the overlays and the chart lay out again.
    if (notify) notifyViewportChange();
  }

  /** A control that acts on touch-down (no click delay), with a pressed look while held. */
  private button(className: string, name: string, onPress: () => void): HTMLDivElement {
    const el = document.createElement('div');
    el.className = `tc-btn ${className}`;
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', name);
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.add('down');
      onPress();
    });
    const up = () => el.classList.remove('down');
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    return el;
  }

  private showSpeed(speed: number): void {
    if (speed === this.shownSpeed) return;
    this.shownSpeed = speed;
    this.digitEls.forEach((el, d) => el.classList.toggle('on', d === speed));
    if (this.stepDigit && this.layout) {
      const glyph = Math.max(7, Math.round((this.layout.keys[0].w * 0.42) / 7) * 7);
      this.stepDigit.replaceChildren(label(String(speed), ROM_RGB.$FC, glyph));
    }
  }

  private onStickDown = (e: PointerEvent): void => {
    e.preventDefault();
    if (this.stickPointer !== null) return;
    this.stickPointer = e.pointerId;
    this.stickEl?.setPointerCapture?.(e.pointerId);
    this.stickEl?.classList.add('down');
    this.onStickMove(e);
  };

  private onStickMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.stickPointer || !this.layout || !this.stickEl) return;
    const rect = this.stickEl.getBoundingClientRect();
    const r = this.layout.stick.r;
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    const d = Math.hypot(dx, dy);
    const m = d > r * 0.6 ? (r * 0.6) / d : 1;
    if (this.knobEl) this.knobEl.style.transform = `translate(${dx * m}px, ${dy * m}px)`;
    this.host.stick(stickFromOffset(dx, dy, r), stickVector(dx, dy, r));
  };

  private onStickUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.stickPointer) return;
    this.releaseStick();
  };

  private releaseStick(): void {
    if (this.stickPointer === null) return;
    this.stickPointer = null;
    this.stickEl?.classList.remove('down');
    if (this.knobEl) this.knobEl.style.transform = '';
    this.host.stick({ x: 0, y: 0 }, { x: 0, y: 0 });
  }

  dispose(): void {
    window.removeEventListener('pointerdown', this.onAnyPointer, true);
    this.unsubscribeViewport();
    this.unsubscribe();
    setFrameOverride(null);
    this.root.remove();
  }
}
