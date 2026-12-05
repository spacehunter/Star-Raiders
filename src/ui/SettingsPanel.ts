/**
 * The settings panel inside the pause menu (OVERHAUL_PLAN Phase 13; Part 4 bends 1, 2, 3, 5, 8, 9).
 * Every look/control setting in one place, in the game's own font. The original had none
 * (MANUAL_SPEC §5.11: P only froze the game); rules and numbers never depend on these.
 */
import { clampVolume, getSettings, updateSettings, type Settings } from '../core/settings';
import { ROM_RGB } from '../render/palette';
import { pixelButton, textCanvas } from './pixelText';
import { fullscreenOffered, isFullscreen, toggleFullscreen } from './fullscreen';

export interface SettingRow {
  /** Stable id (class name and tests). */
  id: string;
  label: string;
  /** The value as shown on its button. */
  value: (s: Settings) => string;
  /** The change a tap on the value makes. */
  next: (s: Settings) => Partial<Settings>;
  /** Volume only: a − and a + button around the value. */
  stepper?: { down: (s: Settings) => Partial<Settings>; up: (s: Settings) => Partial<Settings> };
}

const onOff = (b: boolean) => (b ? 'ON' : 'OFF');

export const SETTING_ROWS: readonly SettingRow[] = [
  { id: 'crt', label: 'CRT FILTER', value: (s) => onOff(s.crt), next: (s) => ({ crt: !s.crt }) },
  {
    id: 'stars',
    label: 'STARS',
    value: (s) => (s.stars === 'enhanced' ? 'MORE 48' : 'ROM 12'),
    next: (s) => ({ stars: s.stars === 'enhanced' ? 'classic' : 'enhanced' }),
  },
  { id: 'mouse', label: 'MOUSE STEER', value: (s) => onOff(s.mouse), next: (s) => ({ mouse: !s.mouse }) },
  { id: 'wasd', label: 'WASD STEER', value: (s) => onOff(s.wasd), next: (s) => ({ wasd: !s.wasd }) },
  { id: 'sound', label: 'SOUND', value: (s) => onOff(!s.muted), next: (s) => ({ muted: !s.muted }) },
  {
    id: 'volume',
    label: 'VOLUME',
    value: (s) => String(s.volume),
    next: (s) => ({ volume: clampVolume(s.volume + 1), muted: false }),
    stepper: {
      down: (s) => ({ volume: clampVolume(s.volume - 1), muted: false }),
      up: (s) => ({ volume: clampVolume(s.volume + 1), muted: false }),
    },
  },
  {
    id: 'touch',
    label: 'TOUCH PAD',
    value: (s) => s.touch.toUpperCase(),
    next: (s) => ({ touch: s.touch === 'auto' ? 'on' : s.touch === 'on' ? 'off' : 'auto' }),
  },
  { id: 'hints', label: 'NOVICE HINTS', value: (s) => onOff(s.hints), next: (s) => ({ hints: !s.hints }) },
  {
    id: 'slow',
    label: 'NOVICE SPEED',
    value: (s) => (s.slowNovice ? 'SLOW' : 'NORMAL'),
    next: (s) => ({ slowNovice: !s.slowNovice }),
  },
  { id: 'dcmarks', label: 'DC MARKS', value: (s) => onOff(s.dcMarks), next: (s) => ({ dcMarks: !s.dcMarks }) },
];

/** The panel: one row per setting, label left, value button(s) right. */
export function settingsPanel(onChange: () => void): HTMLDivElement {
  const grid = document.createElement('div');
  grid.className = 'settings-grid';
  const s = getSettings();
  const apply = (patch: (s: Settings) => Partial<Settings>) => () => {
    updateSettings(patch(getSettings()));
    onChange();
  };
  // Full screen first: not a stored setting but the page's state, so it flips at once and the
  // pause menu redraws when the browser reports the change (or the player leaves it another way).
  if (fullscreenOffered()) {
    const name = textCanvas([[['FULL SCREEN', ROM_RGB.$AF]]]);
    name.classList.add('settings-label');
    const cell = document.createElement('div');
    cell.className = 'settings-value settings-fullscreen';
    cell.append(pixelButton(onOff(isFullscreen()), ROM_RGB.$B8, () => void toggleFullscreen(), 'option-btn'));
    grid.append(name, cell);
  }
  for (const row of SETTING_ROWS) {
    const name = textCanvas([[[row.label, ROM_RGB.$AF]]]);
    name.classList.add('settings-label');
    const cell = document.createElement('div');
    cell.className = `settings-value settings-${row.id}`;
    if (row.stepper) {
      cell.append(
        pixelButton('-', ROM_RGB.$FC, apply(row.stepper.down), 'option-btn step-btn'),
        textCanvas([[[row.value(s).padStart(2), ROM_RGB.$FC]]]),
        pixelButton('+', ROM_RGB.$FC, apply(row.stepper.up), 'option-btn step-btn')
      );
    } else {
      cell.append(pixelButton(row.value(s), ROM_RGB.$B8, apply(row.next), 'option-btn'));
    }
    grid.append(name, cell);
  }
  return grid;
}
