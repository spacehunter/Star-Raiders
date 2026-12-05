/**
 * Part 4 bend 7: the pause menu (MANUAL_SPEC §5, §5.11). P (or Esc) stops the mission as the
 * original did; this small card adds the key help. Any key or a stick move goes on; X aborts the
 * mission and rates it (§3, the 800's Atari key). The buttons work by mouse or touch.
 * SETTINGS swaps the key help for the settings panel (Phase 13) and KEYS swaps it back.
 */
import { getSettings } from '../core/settings';
import { ROM_RGB } from '../render/palette';
import { pixelButton, textCanvas, type PixelLine } from './pixelText';
import { settingsPanel } from './SettingsPanel';
import { onViewportChange } from './viewport';
import { onFullscreenChange } from './fullscreen';

export interface PauseActions {
  resume(): void;
  abort(): void;
}

/** The key-help lines (keys in mint, what they do in light blue-green). */
export function pauseHelpLines(wasd: boolean, sound: { volume: number; muted: boolean } = { volume: 7, muted: false }): PixelLine[] {
  const key = ROM_RGB.$B8;
  const txt = ROM_RGB.$AF;
  const row = (k: string, what: string): PixelLine => [[k.padEnd(7), key], [what, txt]];
  return [
    [['       PAUSED', ROM_RGB.$FC]],
    [[' ', txt]],
    [['ANY KEY OR STICK:', ROM_RGB.$5A]],
    [['  GO ON', txt]],
    [[' ', txt]],
    row('0-9', 'ENGINE SPEED'),
    row(wasd ? 'F R' : 'F A', 'FRONT / AFT VIEW'),
    row('G', 'GALACTIC CHART'),
    row('L', 'LONG RANGE SCAN'),
    row('H', 'HYPERWARP'),
    row(wasd ? 'Q' : 'S', 'SHIELDS'),
    row('C', 'ATTACK COMPUTER'),
    row('T', 'TRACKING COMPUTER'),
    row('M', 'MANUAL TARGET'),
    row('SPACE', 'FIRE PHOTONS'),
    row(wasd ? 'WASD' : 'ARROWS', 'STEER'),
    row('P ESC', 'PAUSE'),
    row('X', 'ABORT MISSION'),
    // Bend 8: the sound keys, with the current setting.
    row('N', sound.muted ? 'SOUND OFF (MUTED)' : 'SOUND ON / MUTE'),
    row('- =', `VOLUME ${sound.volume}`),
  ];
}

/** Shrink the card (whole layout, crisp text) when the screen is too short or narrow for it. */
function fitCard(root: HTMLElement, card: HTMLElement): void {
  card.style.transform = '';
  const room = 0.96;
  const k = Math.min(1, (root.clientHeight * room) / card.offsetHeight, (root.clientWidth * room) / card.offsetWidth);
  if (k < 1) card.style.transform = `scale(${k})`;
}

export class PauseOverlay {
  private readonly root: HTMLDivElement;
  private readonly actions: PauseActions;
  private page: 'keys' | 'settings' = 'keys';
  private readonly unsubscribe: () => void;
  private readonly unsubscribeFullscreen: () => void;

  constructor(container: HTMLElement, actions: PauseActions) {
    this.actions = actions;
    this.root = document.createElement('div');
    this.root.className = 'overlay pause-overlay';
    this.root.hidden = true;
    container.appendChild(this.root);
    this.unsubscribe = onViewportChange(this.refit);
    // The FULL SCREEN row shows the page's state: redraw it when that changes.
    this.unsubscribeFullscreen = onFullscreenChange(() => {
      if (this.visible && this.page === 'settings') this.show('settings');
    });
  }

  private refit = (): void => {
    const card = this.root.firstElementChild as HTMLElement | null;
    if (!this.root.hidden && card) fitCard(this.root, card);
  };

  get visible(): boolean {
    return !this.root.hidden;
  }

  /** Which page the card shows: the key help or the settings. */
  get currentPage(): 'keys' | 'settings' {
    return this.page;
  }

  show(page: 'keys' | 'settings' = this.visible ? this.page : 'keys'): void {
    this.page = page;
    this.root.replaceChildren();
    const card = document.createElement('div');
    card.className = 'overlay-card';
    card.dataset.page = page;
    const s = getSettings();
    if (page === 'keys') {
      card.appendChild(textCanvas(pauseHelpLines(s.wasd, s), { pad: 2 }));
    } else {
      card.appendChild(textCanvas([[['      SETTINGS', ROM_RGB.$FC]]], { pad: 2 }));
      card.appendChild(settingsPanel(() => this.show('settings')));
    }
    const buttons = document.createElement('div');
    buttons.className = 'overlay-buttons';
    buttons.append(
      pixelButton('RESUME', ROM_RGB.$B8, () => this.actions.resume(), 'resume-btn'),
      page === 'keys'
        ? pixelButton('SETTINGS', ROM_RGB.$AF, () => this.show('settings'), 'settings-btn')
        : pixelButton('KEYS', ROM_RGB.$AF, () => this.show('keys'), 'keys-btn'),
      pixelButton('ABORT', ROM_RGB.$FC, () => this.actions.abort(), 'abort-btn')
    );
    card.appendChild(buttons);
    this.root.appendChild(card);
    this.root.hidden = false;
    fitCard(this.root, card);
  }

  hide(): void {
    this.root.hidden = true;
  }

  dispose(): void {
    this.unsubscribe();
    this.unsubscribeFullscreen();
    this.root.remove();
  }
}
