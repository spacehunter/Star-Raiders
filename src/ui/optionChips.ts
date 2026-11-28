/**
 * The look/control settings (OVERHAUL_PLAN Part 4, bends 1–3) as small toggles in the game's own
 * font. They used to sit on the attract title; the original had nothing there (MANUAL_SPEC
 * §17.11), so they now live in the pause menu.
 */
import { getSettings, updateSettings, type Settings } from '../core/settings';
import { ROM_RGB } from '../render/palette';
import { pixelButton } from './pixelText';

export const OPTIONS: ReadonlyArray<{ label: (s: Settings) => string; next: (s: Settings) => Partial<Settings> }> = [
  { label: (s) => `STARS:${s.stars === 'enhanced' ? 'MORE' : 'ROM'}`, next: (s) => ({ stars: s.stars === 'enhanced' ? 'classic' : 'enhanced' }) },
  { label: (s) => `CRT:${s.crt ? 'ON' : 'OFF'}`, next: (s) => ({ crt: !s.crt }) },
  { label: (s) => `WASD:${s.wasd ? 'ON' : 'OFF'}`, next: (s) => ({ wasd: !s.wasd }) },
  { label: (s) => `MOUSE:${s.mouse ? 'ON' : 'OFF'}`, next: (s) => ({ mouse: !s.mouse }) },
];

/** A row of the four toggles; `onChange` runs after a setting flips (to redraw what depends on it). */
export function optionChips(onChange: () => void): HTMLDivElement {
  const row = document.createElement('div');
  row.className = 'option-row';
  const s = getSettings();
  for (const o of OPTIONS) {
    row.appendChild(
      pixelButton(o.label(s), ROM_RGB.$A6, () => {
        updateSettings(o.next(getSettings()));
        onChange();
      }, 'option-btn')
    );
  }
  return row;
}
