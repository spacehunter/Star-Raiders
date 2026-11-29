/**
 * Power-on, attract mode, START, the mission, the end sequence, the debrief and back
 * (MANUAL_SPEC §3, §17.10, §17.11; OVERHAUL_PLAN Phase 11, Part 4 bends 6 and 7).
 *
 * There is no separate title screen: the game itself is the attract screen (§17.11). One Game in
 * attract mode flies the demo; START replaces it with a mission Game; when the mission ends that
 * Game plays the end sequence over its own demo flight, the debrief teletype prints over it, and
 * the same Game goes back to the attract title.
 */
import './style.css';
import { Game } from './game/Game';
import type { DifficultyLevel } from './game/GameState';
import { installDebugHook } from './core/debug';
import { seedFromUrl, setSeed } from './core/rng';
import { addRankRecord } from './core/rankHistory';
import { consoleCommand, nextLevel, type SessionMode } from './sim/session';
import type { Debrief } from './sim/debrief';
import type { MissionLevel } from './rules/levels';
import { AttractOverlay } from './ui/AttractOverlay';
import { debriefTeletypeLines } from './ui/debriefTeletype';
import { audioKeyFor, audioKeyPatch } from './audio/keys';
import { getSettings, updateSettings } from './core/settings';
import { keyCodeOf } from './input/Input';
import { TouchControls } from './ui/TouchControls';
import { registerServiceWorker } from './pwa';

class StarRaiders {
  private readonly container: HTMLElement;
  private game: Game;
  private level: MissionLevel = 'NOVICE';
  private mode: SessionMode = 'attract';
  private readonly attract: AttractOverlay;
  readonly touch: TouchControls;

  constructor(container: HTMLElement) {
    this.container = container;
    this.touch = new TouchControls(container, {
      layoutWanted: () => this.mode === 'mission',
      controlsLive: () => this.sessionMode === 'mission' && !this.game.isPaused,
      press: (a) => this.game.pressAction(a),
      stick: (st, analog) => this.game.setTouchStick(st, analog),
      speed: () => this.game.engineKey,
    });
    this.attract = new AttractOverlay(container, { select: () => this.select(), start: () => this.start() });
    window.addEventListener('keydown', this.onKeyDown);
    // Bend 6: a tap or click anywhere on the screen works the debrief teletype (and skips the end sequence).
    container.addEventListener('pointerdown', this.onPointerDown);
    // Power-on: NOVICE MISSION, then STAR RAIDERS / COPYRIGHT ATARI 1979 over the demo flight.
    this.game = new Game(container, this.level, { mode: 'attract' });
    this.game.start();
    this.showAttract();
  }

  getGame(): Game {
    return this.game;
  }

  /** The console's mode: a mission whose end sequence is playing counts as 'ending'. */
  get sessionMode(): SessionMode {
    if (this.mode === 'mission' && this.game.currentPhase === 'ending') return 'ending';
    return this.mode;
  }

  get selectedLevel(): MissionLevel {
    return this.level;
  }

  /** SELECT: the next level (§3). */
  select(): void {
    if (this.mode !== 'attract') return;
    this.setLevel(nextLevel(this.level));
  }

  setLevel(level: MissionLevel): void {
    if (this.mode !== 'attract') return;
    this.level = level;
    this.game.showAttract(level);
    this.showAttract();
  }

  /** START (§3). With ?seed=<n> every mission replays from that seed. */
  start(level: MissionLevel = this.level): void {
    this.level = level;
    const seed = seedFromUrl();
    if (seed !== null) setSeed(seed);
    this.startMission(level);
  }

  /** Start a mission with the RNG as it is (the debug hook seeds it first). */
  startMission(level: DifficultyLevel): void {
    this.level = level;
    this.game.dispose();
    this.attract.hide();
    this.mode = 'mission';
    this.game = new Game(this.container, level, {
      mode: 'mission',
      onEndSequence: (d) => this.showDebrief(d),
      onIdle: () => this.backToAttract(),
      onUpdate: () => this.touch.sync(),
    });
    this.game.start();
    this.touch.sync();
  }

  /** Enter / Space / Esc: skip the end sequence, or work the debrief teletype as START. */
  continue(): void {
    const mode = this.sessionMode;
    if (mode === 'ending') this.game.skipEndSequence();
    else if (mode === 'debrief') this.debriefPress(true);
  }

  /**
   * A key or tap on the debrief teletype: the first finishes the line, a second prints the rest.
   * Once PRESS START is up, START (Enter, Space, Esc) or a tap goes back to the attract mode.
   */
  debriefPress(start: boolean): void {
    if (this.sessionMode !== 'debrief') return;
    if (this.game.teletypeDone) {
      if (start) this.backToAttract();
      return;
    }
    this.game.teletypePress();
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button > 0) return;
    const mode = this.sessionMode;
    if (mode !== 'ending' && mode !== 'debrief') return;
    e.preventDefault();
    if (mode === 'ending') this.game.skipEndSequence();
    else this.debriefPress(true);
  };

  private showDebrief(d: Debrief): void {
    this.mode = 'debrief';
    this.touch.sync();
    const r = d.rating;
    const history = addRankRecord({
      at: new Date().toISOString(),
      level: r.level,
      outcome: r.outcome,
      rank: r.rank,
      classNumber: r.classNumber,
      total: r.total,
    });
    this.game.showTeletype(debriefTeletypeLines(d, history));
  }

  private backToAttract(): void {
    this.mode = 'attract';
    this.touch.sync();
    this.game.showAttract(this.level);
    this.showAttract();
  }

  private showAttract(): void {
    this.attract.show();
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const code = keyCodeOf(e);
    // Tab is SELECT here, never focus navigation.
    if (code === 'Tab') e.preventDefault();
    // Bend 8: N mutes, - and = set the volume, in every mode (volume keys may auto-repeat).
    const audioKey = audioKeyFor(code);
    if (audioKey) {
      if (e.repeat && audioKey === 'mute') return;
      e.preventDefault();
      updateSettings(audioKeyPatch(audioKey, getSettings()));
      return;
    }
    if (e.repeat) return;
    const cmd = consoleCommand(this.sessionMode, code);
    if (!cmd) return;
    e.preventDefault();
    switch (cmd.type) {
      case 'select':
        return this.select();
      case 'level':
        return this.setLevel(cmd.level);
      case 'start':
        return this.start();
      case 'continue':
        return this.continue();
      case 'debrief':
        return this.debriefPress(cmd.start);
    }
  };
}

/**
 * No zooming the game (touch-action: none in style.css covers taps; these cover what iOS still
 * zooms by itself): a double tap anywhere, and Safari's pinch gesture events.
 */
function blockZoom(): void {
  document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  blockZoom();
  const container = document.getElementById('game-container');
  if (!container) {
    console.error('Game container not found');
    return;
  }

  const app = new StarRaiders(container);
  registerServiceWorker();

  if (new URLSearchParams(window.location.search).get('debug') === '1') {
    installDebugHook({
      getGame: () => app.getGame(),
      startGame: (difficulty) => app.startMission(difficulty),
      session: () => ({ mode: app.sessionMode, level: app.selectedLevel }),
      touchLayout: () => app.touch.current,
    });
  }
});
