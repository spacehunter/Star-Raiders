/** Where the renderer's frame sits on the page, in CSS pixels (the renderer works in device pixels). */
import { frameRect as deviceFrameRect, PANEL_LINES } from '../render/Renderer';
import { PLAYFIELD_H } from '../render/projection';

/** Playfield rows above the control panel band (overlays on the band start here). */
export const PLAYFIELD_ROWS_FOR_OVERLAY = PLAYFIELD_H;

export type CssRect = { x: number; y: number; w: number; h: number; k: number };

/** The frame in CSS pixels for a cssW × cssH game area at pixel ratio dpr; `k` is CSS px per frame pixel. */
export function frameRectAt(cssW: number, cssH: number, dpr: number): CssRect {
  const r = deviceFrameRect(Math.round(cssW * dpr), Math.round(cssH * dpr));
  return { x: r.x / dpr, y: r.y / dpr, w: r.w / dpr, h: r.h / dpr, k: r.k / dpr };
}

export function frameRect(cssW: number, cssH: number): CssRect {
  return frameRectAt(cssW, cssH, window.devicePixelRatio || 1);
}

/** The attract console (SELECT / START): the black panel band under the playfield, in CSS pixels. */
export function attractConsoleRect(cssW: number, cssH: number, dpr: number): CssRect {
  const r = frameRectAt(cssW, cssH, dpr);
  return { x: r.x, y: r.y + PLAYFIELD_ROWS_FOR_OVERLAY * r.k, w: r.w, h: PANEL_LINES * r.k, k: r.k };
}
