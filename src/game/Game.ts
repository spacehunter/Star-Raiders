import { GameLoop } from './GameLoop';
import { GameState, ViewMode, DifficultyLevel } from './GameState';
import { Input, type Action } from '../input/Input';
import { PokeySynth, barrelPan, panFor, type SoundEvent } from '../audio/pokey';
import { ControlPanel, type TrackedPosition } from '../ui/ControlPanel';
import { GalacticChart } from '../views/GalacticChart';
import { ChartCursorMover, type ChartStick } from '../sim/chartCursor';
import { createRng, getSeed, random } from '../core/rng';
import { getSettings, onSettingsChange, updateSettings, type Settings } from '../core/settings';
import { SimClock, type LoopEvents } from '../core/clock';
import { EnergySim } from '../sim/energy';
import { MissionScore, rateMission } from '../sim/rating';
import { approachVelocity, STICK_CENTERED, type Stick } from '../sim/motion';
import { Docking, inOrbitPosition, type DockEvent } from '../sim/docking';
import type { MissionOutcome } from '../rules/rating';
import { VELOCITY_TAB } from '../rules/speed';
import { WARP_NEW_VELOCITY } from '../sim/hyperwarp';
import { Hyperwarp, type WarpEvent } from '../sim/hyperwarp';
import { type Subsystem, type SubsystemStatus } from '../rules/damage';
import { DamageControl, STATUS_BITS, computerFunctions, computerReadoutsLive, engineKeyFor, jitterVelocity, scanState } from '../sim/damage';
import { MSG, PHRASE } from '../rules/messages';
import { Galaxy, RadioFeed, GALAXY_COLUMNS, GALAXY_ROWS, type GalaxyEvent, type SectorPos } from '../sim/galaxy';
import { Renderer, type SpaceFrame, type SpaceObject } from '../render/Renderer';
import { buildScan, type ScanObject, type ScanPicture } from '../render/scan';
import { resolveShipHit, VICINITY_MASK_TABLE, visibleFragments, ZylonSim, type SimView, type ZylonEvent, type ZylonType } from '../sim/zylons';
import { AttackComputer, trackingView, type AttackDisplay, type TrackedObject } from '../sim/attackComputer';
import { CLASSIC_STARS, ENHANCED_STARS, Starfield, type StarView } from '../render/starfield';
import type { SpaceView } from '../render/projection';
import { IdleTimer, PauseControl, attractPhrase, endSequencePhrase } from '../sim/session';
import { EndSequence, endingLoopRate } from '../sim/endSequence';
import { buildDebrief, type Debrief } from '../sim/debrief';
import { Teletype, lineText, type TeletypeEvent, type TeletypeLine, type TeletypePress } from '../ui/teletype';
import { PauseOverlay } from '../ui/PauseOverlay';
import { TutorialOverlay } from '../ui/TutorialOverlay';
import { noviceHint, type HintView } from '../ui/tutorial';
import type { MissionLevel } from '../rules/levels';

export type DebugSpawnType = ZylonType | 'starbase';

export interface GameDebugApi {
  state(): Record<string, unknown>;
  galaxy(): Array<Record<string, unknown>>;
  teleport(x: number, y: number): void;
  spawn(type: DebugSpawnType, distance?: number, x?: number, y?: number): void;
  setView(view: ViewMode): void;
  step(n?: number): void;
  resume(): void;
  hyperwarp(x: number, y: number): void;
  warp(): Record<string, unknown>;
  dock(): void;
  starbase(): Record<string, unknown>;
  setEnergy(units: number): void;
  setSpeed(key: number): void;
  setShields(on: boolean): void;
  setDamage(system: Subsystem, status: SubsystemStatus): void;
  damageReport(system: Subsystem, status: 'damaged' | 'destroyed'): void;
  damage(): Record<string, unknown>;
  repairAll(): void;
  scan(): Record<string, unknown>;
  setKills(n: number): void;
  moveCursor(x: number, y: number): void;
  surround(): SectorPos | null;
  toFleetTick(n?: number): number;
  killSector(): number;
  stick(x: number, y: number): void;
  /** Hold an analogue push on the chart cursor (−1..+1 per axis; 0, 0 releases it). */
  chartStick(x: number, y: number): void;
  /** Place the chart cursor at a PM point (column 0..127, row 0..127), as the stick would. */
  cursorPoint(col: number, row: number): void;
  press(action: Action): void;
  settings(patch?: Partial<Settings>): Settings;
  redAlert(loops?: number): void;
  stars(): Array<{ x: number; y: number; z: number; col: number | null; row: number | null; color: number }>;
  zylons(): Record<string, unknown>;
  attack(): Record<string, unknown>;
  meteor(x: number, y: number, z: number): void;
  torpedo(x?: number, y?: number, z?: number): void;
  ending(): {
    outcome: MissionOutcome;
    loops: number;
    done: boolean;
    phase: GamePhase;
    hitFlash: number;
    explosionLife: number;
    fragments: number;
    panel: boolean;
    velocity: number;
  } | null;
  setIdle(loops: number): void;
  pause(): void;
  abort(): void;
  audio(): Record<string, unknown>;
}

/**
 * What the Game is doing (MANUAL_SPEC §17.10, §17.11):
 *   attract  the demo flight with the attract title (no panel)
 *   mission  a mission under way
 *   ending   the mission is over; the end sequence plays on the title line over the demo flight
 *   over     the end sequence has finished; the demo flight goes on under the debrief card
 */
export type GamePhase = 'attract' | 'mission' | 'ending' | 'over';

export interface GameOptions {
  /** 'attract' starts the demo flight; 'mission' (default) a mission. */
  mode?: 'attract' | 'mission';
  /** The end sequence has played: the rating and the debrief card's breakdown (bend 6). */
  onEndSequence?: (debrief: Debrief) => void;
  /** 9 idle minutes: the mission is aborted to the attract mode (§3, §17.11). */
  onIdle?: () => void;
  /** After every update (the touch controls follow the game's state from here). */
  onUpdate?: () => void;
}

/**
 * Bend 9: the NOVICE "slower game" setting runs this fraction of the game loops per second.
 * Every rule still counts in loops, so speeds, drains, costs and the rating are unchanged.
 */
export const SLOW_NOVICE_RATE = 0.7;

/** §17.11: the demo flight cruises at speed key 6. */
const DEMO_SPEED_KEY = 6;

/** Loops the background flashes random colours after a hit with shields up (§17.13). */
const HIT_FLASH_LOOPS = 16;
/** R: REDALERTLIFE on entering a Zylon sector. */
const RED_ALERT_LOOPS = 255;

/** Speed key whose velocity the ship has reached (for rules that read a key, e.g. docking). */
function keyForVelocity(v: number): number {
  let key = 0;
  for (let k = 0; k < VELOCITY_TAB.length; k++) if (VELOCITY_TAB[k] <= v) key = k;
  return key;
}

/**
 * Game - the main controller: simulation loop, views, input and the 2D renderer.
 *
 * Space is the ROM's ship frame (MANUAL_SPEC §17.13): our starship sits at the origin facing
 * +z; each game loop the stick rotates every object 0.89° around it and flying moves every
 * object toward −z (sim/motion.ts).
 */
export class Game {
  private renderer: Renderer;
  private starfield: Starfield;

  // Game systems
  private gameLoop: GameLoop;
  private input: Input;
  private clock: SimClock;
  private energy: EnergySim;
  private missionScore: MissionScore;
  /** The galaxy map: the one source of Zylon counts (sim/galaxy.ts, §17.4). */
  private galaxy: Galaxy;
  private radioFeed: RadioFeed;
  /** Zylon ships, their torpedo, meteors, our photons and explosions (sim/zylons.ts, §16, §17.7, §17.8). */
  private zylons: ZylonSim;
  /** The Attack Computer Display, lock-on markers and lock flag (sim/attackComputer.ts, §11, §17.6). */
  private attackComputer = new AttackComputer();
  /** Subsystem states, DAMAGE CONTROL reports and repair (sim/damage.ts, §7, §17.3). */
  private damageControl: DamageControl;
  /** POKEY-style sound (audio/pokey.ts, §17.12, bend 8). Its AudioContext closes with the game. */
  private audio: PokeySynth;
  private gameState: GameState;
  private unsubscribeSettings: () => void;

  // UI
  private controlPanel: ControlPanel;
  private galacticChart: GalacticChart;
  /**
   * The Long-Range Scan picture of the last game loop (render/scan.ts, §10, §17.3), or null
   * outside the scan. Its own POKEY stream drives the damaged mirror and the blip colours, so
   * the scan never shifts the game's random sequence.
   */
  private scanPicture: ScanPicture | null = null;
  private readonly scanRng = createRng(getSeed() ^ 0x15c4);

  // Flight
  /** Ship velocity in KM per game loop (§17.1 VELOCITYTAB), stepping toward the key's value. */
  private shipVelocity = 0;
  /** The stick read for the last game loop. */
  private stick: Stick = STICK_CENTERED;
  /** Debug override of the stick (window.__sr.stick), or null. */
  private debugStick: Stick | null = null;
  /** Debug: an analogue chart push (−1..+1 per axis) instead of the input's. */
  private debugChartStick: ChartStick | null = null;
  /** Banks partial pushes of the chart cursor between loops (R: SELECTWARP). */
  private readonly chartCursorMover = new ChartCursorMover();
  /** R: REDALERTLIFE — loops left of the red-alert flash. */
  private redAlertLife = 0;
  private hitFlash = 0;

  // State
  private gameTime: number = 0;
  private readonly options: GameOptions;
  private phase: GamePhase;
  /** Bend 5: the NOVICE subtitle and what it needs to know about the mission so far. */
  private readonly tutorial: TutorialOverlay;
  private hintProgress = { warps: 0, dockings: 0, aftLoops: 0, lrsLoops: 0 };

  /** P — pause (§5.11, bend 7). */
  private readonly pause = new PauseControl();
  private readonly pauseOverlay: PauseOverlay;
  /** §3 / §17.11: 32768 idle loops abort the mission to the attract mode. */
  private readonly idle = new IdleTimer();
  private debrief: Debrief | null = null;
  /** The ending under way or last played (sim/endSequence.ts), or null before the first one. */
  private ending: EndSequence | null = null;
  /** Bend 6: the debrief teletype printing over the demo flight, or null. */
  private teletype: Teletype | null = null;
  /** The teletype sounds played, by teletype loop (debug hook: recordings with sound). */
  private teletypeSounds: Array<{ loop: number; type: 'key' | 'return'; ch?: string }> = [];
  /**
   * The demo flight's autopilot (bend: the ROM's demo flies straight; here it banks now and then
   * so the attract screen looks alive). Its own seeded stream, so it never shifts the game's.
   */
  private readonly demoRng = createRng(getSeed() ^ 0xde70);
  private demoStick: Stick = STICK_CENTERED;
  private demoStickLoops = 240;

  /** Hyperwarp: chart positions, phases, the target marker and the landing (sim/hyperwarp.ts, §9, §17.5). */
  private hyperwarp = new Hyperwarp();

  /** Docking: orbit, transfer vessel, TRANSFER COMPLETE or DOCKING ABORTED (sim/docking.ts, §13, §17.9). */
  private docking = new Docking();

  constructor(container: HTMLElement, difficulty: DifficultyLevel = DifficultyLevel.NOVICE, options: GameOptions = {}) {
    this.options = options;
    this.phase = options.mode === 'attract' ? 'attract' : 'mission';

    this.gameState = new GameState();
    this.gameState.reset(difficulty);

    // Renderer and starfield. The stars use their own seeded stream so that the bend
    // settings (12 or 48 stars) never change the game's random sequence.
    this.renderer = new Renderer(container);
    const settings = getSettings();
    this.renderer.setCrt(settings.crt);
    // The renderer's flicker and sparkle draw from their own stream, so drawing never shifts the game's.
    this.renderer.setRandom(createRng(getSeed() ^ 0x0b5e));
    this.starfield = new Starfield(createRng(getSeed() ^ 0x5a17), this.starCount(settings), 'FRONT');
    this.unsubscribeSettings = onSettingsChange((s) => {
      this.renderer.setCrt(s.crt);
      this.applySoundSettings(s);
      this.starfield.setCount(this.starCount(s), this.starView());
    });

    this.gameLoop = new GameLoop();
    this.input = new Input(this.renderer.canvas);
    this.clock = new SimClock();
    this.missionScore = new MissionScore();
    this.energy = new EnergySim(this.gameState, {
      onScoreLoss: (points) => this.missionScore.energyUsed(points),
      onZeroEnergy: () => this.endMission('zeroEnergy'),
    });
    // Galaxy: Zylon groups, starbases and fleet movement (§17.4)
    this.galaxy = new Galaxy(this.gameState.difficulty, random, {
      x: this.gameState.sectorX,
      y: this.gameState.sectorY,
    });
    this.radioFeed = new RadioFeed(this.galaxy);
    this.hyperwarp.setDepartureSector(this.gameState.sectorX, this.gameState.sectorY);
    this.hyperwarp.setArrivalSector(this.gameState.sectorX, this.gameState.sectorY);

    this.zylons = new ZylonSim(random);
    this.audio = new PokeySynth({ volume: settings.volume, muted: settings.muted });

    this.controlPanel = new ControlPanel(this.gameState, random);
    this.damageControl = new DamageControl(this.gameState, this.controlPanel.title, {
      beep: () => this.audio.play('damageReport'), // R: DAMAGE → BEEP $12 (§17.12)
      computerDestroyed: () => {
        // R: DAMAGE — "Switch Attack Computer off" and clear the playfield.
        this.gameState.attackComputerOn = false;
        this.attackComputer.reset();
      },
    });
    this.galacticChart = new GalacticChart(container);
    this.tutorial = new TutorialOverlay(container);
    this.pauseOverlay = new PauseOverlay(container, {
      resume: () => this.resumeFromMenu(),
      abort: () => this.abortFromMenu(),
    });

    // §17.1: a game starts at speed key 6.
    this.shipVelocity = VELOCITY_TAB[this.gameState.targetEngineSpeed];

    if (this.phase === 'attract') this.showAttract(difficulty);
    else this.spawnSectorContents();

    this.gameLoop.setUpdateCallback(this.update);
    this.gameLoop.setRenderCallback(this.render);
  }

  /** WARPSTATE ≠ 0: hyperwarp engaged (acceleration, star trails or hyperspace). */
  private get isHyperwarping(): boolean {
    return this.hyperwarp.engaged;
  }

  /** The chart's hyperwarp destination dot as a sector (§8). */
  private get chartCursor(): SectorPos {
    return this.hyperwarp.arrivalSector;
  }

  private starCount(s: Settings): number {
    return s.stars === 'enhanced' ? ENHANCED_STARS : CLASSIC_STARS;
  }

  /** The view whose space the stars belong to (the chart and scan keep the front field). */
  private spaceView(): SpaceView {
    return this.gameState.currentView === ViewMode.AFT ? 'AFT' : 'FRONT';
  }

  /** The starfield's view: the scan has its own z-x field (R: SETVIEW, INITPOSVEC). */
  private starView(): StarView {
    return this.gameState.currentView === ViewMode.LONG_RANGE_SCAN ? 'LRS' : this.spaceView();
  }

  /**
   * A sector's contents on arrival. Zylon ships enter one at a time from the sector's count
   * (sim/zylons.ts, §17.8); a starbase sector gets its starbase, placed like a Zylon ship
   * (≥ 28928 KM ahead, x and y within the vicinity mask) and no Zylons or meteors (§17.8, §17.9).
   */
  private spawnSectorContents(): void {
    const { sectorX: x, sectorY: y } = this.gameState;
    this.clearSectorContents();
    // R: CLEANUPWARP clears TRACKDIGIT; a starbase sector sets T=2 again every loop.
    if (this.zylons.trackDigit >= 2) this.zylons.trackDigit = 0;
    if (this.galaxy.hasStarbase(x, y)) this.zylons.placeStarbase();
  }

  /** Empty the sector: ships, shots, the starbase and the transfer vessel; no docking. */
  private clearSectorContents(): void {
    this.zylons.clear();
    this.docking.reset();
  }

  public start(): void {
    this.gameLoop.start();
  }

  public stop(): void {
    this.gameLoop.stop();
  }

  /**
   * Update game state (called each frame)
   */
  private update = (deltaTime: number): void => {
    this.updateGame(deltaTime);
    this.updateHint();
    this.options.onUpdate?.();
  };

  /** Bend 5: the NOVICE subtitle for this moment (none on other levels, paused or with hints off). */
  private updateHint(): void {
    const s = this.gameState;
    const on = this.phase === 'mission' && !this.pause.paused && s.difficulty === DifficultyLevel.NOVICE && getSettings().hints;
    const view: HintView =
      s.currentView === ViewMode.AFT ? 'AFT' : s.currentView === ViewMode.GALACTIC_CHART ? 'CHART' : s.currentView === ViewMode.LONG_RANGE_SCAN ? 'LRS' : 'FRONT';
    const lines = on
      ? noviceHint({
          title: this.controlPanel.titleText(),
          view,
          ...this.hintProgress,
          warping: this.isHyperwarping,
          starbaseHere: this.galaxy.hasStarbase(s.sectorX, s.sectorY),
          zylonsHere: this.galaxy.zylonsAt(s.sectorX, s.sectorY),
        })
      : [];
    this.tutorial.update(lines, view, this.galacticChart.drawnBox());
  }

  private updateGame(deltaTime: number): void {
    // Edge-triggered keys: every press since the last frame, in order (no lost taps).
    const actions = this.input.drain();

    if (this.phase !== 'mission') {
      // Attract mode and the end of the mission: the demo flight; the keys belong to the console.
      // While an explosion's fragments fly the loops run at the cartridge's slower pace.
      const rate = this.phase === 'attract' ? 1 : endingLoopRate(this.zylons.explosion?.life ?? 0);
      this.clock.advance(deltaTime * rate, this.demoLoop);
      if (this.teletype) this.playTeletype(this.teletype.advance(deltaTime));
      return;
    }

    // §3 / §17.11: a control key (or a photon, which is the FIRE key) resets the idle timer.
    // The timer runs while paused too, so a game left paused also returns to the attract mode.
    if (actions.length) this.idle.reset();
    if (this.idle.advance(deltaTime)) {
      this.leaveForIdle();
      return;
    }

    if (this.pause.paused) {
      const stick = this.debugStick ?? this.input.readStick();
      const r = this.pause.update(actions, stick);
      if (r) {
        this.pauseOverlay.hide();
        this.audio.setPaused(false);
      }
      if (r === 'abort') this.endMission('aborted');
      return;
    }

    // Bend 9: a slower game for NOVICE (fewer loops per second, the same rules per loop).
    if (this.gameState.difficulty === DifficultyLevel.NOVICE && getSettings().slowNovice) deltaTime *= SLOW_NOVICE_RATE;
    this.gameTime += deltaTime;

    // Fixed-timestep rules: energy, star date, fleets, turning and flying (60 loops/s)
    this.clock.advance(deltaTime, this.simLoop);
    if (this.phase !== 'mission') return;

    for (const action of actions) {
      this.handleAction(action);
      // P stops the mission at once: later keys of the same frame are dropped.
      if (this.phase !== 'mission' || this.pause.paused) return;
    }

    this.gameState.isUnderAttack = this.zylons.torpedoFlying;

    this.renderChart();

    this.checkGameState();
  }

  /**
   * One fixed 1/60 s simulation loop (MANUAL_SPEC §12, §17.1, §17.4, §17.10, §17.13).
   */
  private simLoop = (events: LoopEvents): void => {
    if (this.phase !== 'mission') return;
    this.energy.loop({
      engineKey: this.gameState.targetEngineSpeed,
      shields: this.gameState.shieldsActive,
      computer: this.gameState.attackComputerOn,
      hyperwarp: this.hyperwarp.phase === 'accel', // CLEANUPWARP clears the engine drain in hyperspace
    });
    if (this.phase !== 'mission') return; // zero energy ended the mission
    this.radioFeed.sync(this.gameState.damage.radio);
    if (events.fleetMoveTick) {
      this.missionScore.fleetMoveTick();
      const player = { x: this.gameState.sectorX, y: this.gameState.sectorY };
      this.handleGalaxyEvents(this.galaxy.moveTick(player, this.clock.starDateTicks));
    }
    this.flyLoop();
    if (this.phase !== 'mission') return;
    if (this.gameState.currentView === ViewMode.AFT) this.hintProgress.aftLoops++;
    if (this.gameState.currentView === ViewMode.LONG_RANGE_SCAN) this.hintProgress.lrsLoops++;
    this.audio.engine(this.shipVelocity); // §17.12 engine rumble
    // R: UPDPANEL, UPDTITLE, FLUSHGAMELOOP — readouts, title line, band and shields colours.
    this.controlPanel.loop(this.trackedPosition());
    this.gameState.starDate = this.clock.starDate;
    this.gameState.score = this.missionScore.score;
  };

  /**
   * Game loop steps 8–9 and 16–17 (R: GAMELOOP): read the stick, rotate and move every space
   * object and star, count down the red alert and the hit flash.
   */
  private flyLoop(): void {
    const stick = this.debugStick ?? this.input.readStick();
    this.stick = stick;
    const view = this.gameState.currentView;

    // R: SELECTWARP — in the chart (not in hyperwarp) the stick moves the destination cursor
    // continuously, a PM pixel at a time; touch and gamepad sticks scale it by their push (§17.5).
    if (view === ViewMode.GALACTIC_CHART && !this.isHyperwarping) {
      const push = this.debugChartStick ?? this.input.readChartStick(stick);
      this.hyperwarp.arrival = this.chartCursorMover.step(this.hyperwarp.arrival, push);
    }
    if (view === ViewMode.GALACTIC_CHART) this.galacticChart.markersLoop();

    // Velocity steps 1 KM/loop toward the chosen key, or 255 while hyperwarp is engaged (R: UPDPANEL).
    const target = this.isHyperwarping ? WARP_NEW_VELOCITY : VELOCITY_TAB[this.gameState.targetEngineSpeed];
    this.shipVelocity = approachVelocity(this.shipVelocity, target);
    // §17.3: damaged or destroyed engines make the speed jitter (R: UPDPANEL L9784).
    const jitter = jitterVelocity(this.gameState.damage.engines, target, this.isHyperwarping, () => Math.floor(random() * 256));
    if (jitter !== null) this.shipVelocity = jitter;
    this.gameState.engineSpeed = keyForVelocity(this.shipVelocity);

    // The ROM does not rotate in the Galactic Chart view. In hyperwarp the turn moves the
    // target marker like every other space object: that is how the pilot steers it (§9).
    const turn: Stick = view === ViewMode.GALACTIC_CHART ? STICK_CENTERED : stick;
    // R: INITTRAIL's VELOCITYHI adds 256 KM/loop while the star trails run.
    const flyVelocity = this.shipVelocity + this.hyperwarp.velocityBoost;

    this.starfield.loop(turn, flyVelocity, this.starView(), this.clock.loops & 7);

    // Zylons, torpedoes, meteors and explosions (R: GAMELOOP steps 8–12, 21, 23, 25–27).
    const { sectorX: sx, sectorY: sy } = this.gameState;
    const events = this.zylons.loop({
      turn,
      velocity: flyVelocity,
      view: this.simView(),
      level: this.gameState.difficulty,
      sectorZylons: this.galaxy.zylonsAt(sx, sy),
      starbaseSector: this.galaxy.hasStarbase(sx, sy),
      hyperwarp: this.isHyperwarping,
      count256: this.controlPanel.colors.count256,
      computer: this.computerWorking(),
      photonStatus: this.gameState.damage.photons,
    });
    for (const e of events) {
      this.zylonEvent(e);
      if (this.phase !== 'mission') return; // our ship was destroyed
    }
    this.computerLoop();
    this.dockingLoop(stick);

    // GAMELOOP step 30: HYPERWARP.
    const warpEvents = this.hyperwarp.loop({
      velocity: this.shipVelocity,
      front: view === ViewMode.FRONT,
      level: this.gameState.difficulty,
      turn,
      randomByte: () => Math.floor(random() * 256),
    });
    for (const e of warpEvents) this.warpEvent(e);

    if (this.redAlertLife > 0) this.redAlertLife--;
    if (this.hitFlash > 0) this.hitFlash--;

    // GAMELOOP steps 14–15: the scan's pixels and blips for this loop.
    this.scanPicture = view === ViewMode.LONG_RANGE_SCAN ? this.buildScanPicture() : null;
  }

  /** The attack computer is switched on (C) and not destroyed (§5.3, §17.3). */
  private computerWorking(): boolean {
    return this.gameState.attackComputerOn && computerFunctions(this.gameState.damage.computer);
  }

  /**
   * GAMELOOP steps 23–24 (§5.8, §5.10, §11, §17.6): T=3 while hyperwarping and T=2 in a starbase
   * sector (T=2 overrides T=3), the Attack Computer Display in the Front view, and the tracking
   * computer flipping between the Front and Aft views to keep the target in sight.
   */
  private computerLoop(): void {
    if (this.hyperwarp.markerShown) this.zylons.trackDigit = 3;
    if (this.zylons.starbase.alive) this.zylons.trackDigit = 2;
    if (!this.computerWorking()) return;
    const view = this.gameState.currentView;
    const target = this.trackedObject();
    if (view === ViewMode.FRONT) this.attackComputer.loop(target);
    if (!this.gameState.trackingComputerOn || !target) return;
    if (view !== ViewMode.FRONT && view !== ViewMode.AFT) return;
    const flip = trackingView(view === ViewMode.FRONT ? 'FRONT' : 'AFT', target.z);
    if (flip) this.switchView(flip === 'AFT' ? ViewMode.AFT : ViewMode.FRONT);
  }

  /**
   * The object behind the target digit, ship frame in KM (§5.8): 0/1 a Zylon ship, 2 the
   * starbase, 3 the hyperwarp marker. Null when it is not there.
   */
  private trackedObject(): TrackedObject | null {
    const digit = this.zylons.trackDigit;
    if (digit === 2) {
      const sb = this.zylons.starbase;
      return sb.alive ? { x: sb.x, y: sb.y, z: sb.z } : null;
    }
    if (digit === 3) return this.warpMarkerPosition();
    const ship = this.zylons.trackedShip();
    return ship ? { x: ship.x, y: ship.y, z: ship.z } : null;
  }

  /**
   * T=3: the hyperwarp target marker (PLAYER3) in the ship frame (KM), 7936..8191 KM ahead,
   * or null when it is not shown (§5.8, §17.5).
   */
  private warpMarkerPosition(): TrackedObject | null {
    if (!this.hyperwarp.markerShown) return null;
    const m = this.hyperwarp.marker;
    return { x: m.x, y: m.y, z: m.z };
  }

  /** The ROM's SHIPVIEW for the Zylon simulation. */
  private simView(): SimView {
    switch (this.gameState.currentView) {
      case ViewMode.AFT:
        return 'AFT';
      case ViewMode.GALACTIC_CHART:
        return 'CHART';
      case ViewMode.LONG_RANGE_SCAN:
        return 'LRS';
      default:
        return 'FRONT';
    }
  }

  /** React to one event of the Zylon simulation (§16, §17.7, §17.12). */
  private zylonEvent(e: ZylonEvent): void {
    switch (e.type) {
      case 'zylonDestroyed':
        // §17.12: the explosion sounds when the torpedo arrives (its flight time is the delay).
        this.playAt('zylonExplosion', this.explosionPosition());
        this.zylonKilled(e.debug);
        break;
      case 'starbaseDestroyed':
        this.starbaseShot();
        break;
      case 'basestarHit':
      case 'shotDown':
        // The torpedo bursts (INITEXPL) on a surviving basestar, a meteor or a Zylon torpedo.
        this.playAt('zylonExplosion', this.explosionPosition());
        break;
      case 'shipHit':
        this.shipHit(e.by, e.torpedoLife);
        break;
      case 'autoFired':
        // R: TRIGGER — the locked salvo's second torpedo, at the usual cost (§12.1, §17.6).
        this.energy.firePhoton();
        // The torpedo just launched is the younger one: the higher life.
        this.playPhoton(this.zylons.photons[1].life > this.zylons.photons[0].life ? 1 : 0);
        break;
      default:
        break;
    }
  }

  /**
   * GAMELOOP steps 26–27: the Zylon torpedo or a meteor hit us (§5.9, §16, §17.3, §17.7).
   * The hit test reads SHIELDSCOLOR, so damaged shields protect only while they flicker on.
   */
  private shipHit(by: 'torpedo' | 'meteor', torpedoLife: number): void {
    const r = resolveShipHit({
      shieldsUp: this.controlPanel.colors.shieldsUp,
      level: this.gameState.difficulty,
      damage: this.gameState.damage,
      by,
      torpedoLife,
      randomByte: () => Math.floor(random() * 256),
    });
    if (r.destroyed) {
      // SHIP DESTROYED BY ZYLON FIRE (R: GAMELOOP step 27): the torpedo's explosion is already
      // set off on us; front view, panel hidden, the screen flashes, then the end sequence.
      this.audio.play('starshipExplosion');
      this.switchView(ViewMode.FRONT);
      this.endMission('destroyed');
      return;
    }
    // §17.12 shield explosion first: a damage report's beep plays on the beeper voice beside it.
    this.audio.play('shieldExplosion');
    if (r.damage) this.reportDamage(r.damage.system, r.damage.status);
    this.hitFlash = HIT_FLASH_LOOPS; // §17.13: the screen flashes random colours
    this.energy.hit(); // −100 (§12.1, §17.1)
  }

  /**
   * Every live PLAYER on the Long-Range Scan, ship frame in KM (R step 15 draws all of them as
   * blips): Zylon ships, the meteor or Zylon torpedo, photons, the starbase, the warp marker.
   */
  private scanObjects(): ScanObject[] {
    const out: ScanObject[] = [];
    const z = this.zylons;
    for (const s of z.ships) if (s.alive) out.push({ kind: s.type, x: s.x, z: s.z });
    if (z.pl2.life > 0) out.push({ kind: z.pl2.kind === 'meteor' ? 'meteor' : 'zylonTorpedo', x: z.pl2.x, z: z.pl2.z });
    for (const p of z.photons) if (p.life > 0) out.push({ kind: 'photon', x: p.x, z: p.z });
    if (z.starbase.alive) out.push({ kind: 'starbase', x: z.starbase.x, z: z.starbase.z });
    if (z.vessel.alive) out.push({ kind: 'transferVessel', x: z.vessel.x, z: z.vessel.z });
    const warp = this.hyperwarp;
    if (warp.markerShown) out.push({ kind: 'warpMarker', x: warp.marker.x, z: warp.marker.z });
    return out;
  }

  /** One loop of the Long-Range Scan (render/scan.ts; §10, §17.3, §17.13). */
  private buildScanPicture(): ScanPicture {
    const d = this.gameState.damage;
    const byte = () => Math.floor(this.scanRng() * 256);
    return buildScan(
      {
        scan: scanState(d.sectorScan, d.computer),
        stars: this.hyperwarp.phase === 'hyperspace' ? [] : this.starfield.all,
        fragments: visibleFragments(this.zylons.explosion),
        objects: this.scanObjects(),
        count8: this.clock.loops & 7,
      },
      byte,
      byte
    );
  }

  /**
   * A Zylon ship in the player's sector was destroyed: count it and take it off the map.
   */
  private zylonKilled(debug: boolean): void {
    this.gameState.enemiesDestroyed++;
    this.missionScore.zylonDestroyed();
    if (debug) return; // placed by the debug hook: not on the map
    this.handleGalaxyEvents(this.galaxy.destroyZylon(this.gameState.sectorX, this.gameState.sectorY));
  }

  /**
   * React to galaxy events (§8.2, §7 Sub-Space Radio, §17.4, §17.10).
   */
  private handleGalaxyEvents(events: GalaxyEvent[]): void {
    for (const e of events) {
      switch (e.type) {
        case 'starbaseSurrounded':
          // §17.4: the long message with the "message from starbase" tune (when the radio relays it).
          if (this.radioFeed.relaysMessages) {
            this.controlPanel.setTitle(PHRASE.STARBASE_SURROUNDED);
            this.audio.play('starbaseMessage');
          }
          break;
        case 'starbaseDestroyed': {
          this.missionScore.starbaseDestroyedByZylons(); // -18 (§14.1)
          if (this.radioFeed.relaysMessages) this.controlPanel.setTitle(PHRASE.STARBASE_DESTROYED);
          if (e.x === this.gameState.sectorX && e.y === this.gameState.sectorY) {
            // The debris becomes two Zylons right here; they enter from the new count (§8.2).
            // R: DOCKING finds the chart no longer marks a starbase: explosion and noise.
            this.zylons.destroyStarbase();
            this.docking.reset();
            this.playAt('shieldExplosion', this.zylons.starbase);
          }
          break;
        }
        case 'allZylonsDestroyed':
          this.endMission('complete'); // §1 mission end (1)
          break;
        default:
          break;
      }
    }
  }

  /** Draw the Galactic Chart if it is open and something on it changed (§8). */
  private renderChart(): void {
    if (!this.galacticChart.visible) return;
    const { sectorX, sectorY } = this.gameState;
    const c = this.chartCursor;
    this.galacticChart.render({
      title: this.controlPanel.titleText().trim() || MSG.GALACTIC_CHART,
      sectorsVersion: this.radioFeed.version,
      sectors: () => this.radioFeed.sectors(),
      player: { x: sectorX, y: sectorY },
      cursor: c,
      playerPoint: this.hyperwarp.departure,
      cursorPoint: this.hyperwarp.arrival,
      warpEnergy: this.hyperwarp.chartWarpEnergy,
      targets: this.radioFeed.targets(c.x, c.y),
      starDate: this.gameState.starDate,
      damage: this.gameState.damage,
      dcMarks: getSettings().dcMarks,
    });
  }

  /**
   * Put the hyperwarp destination dot in another sector, clamped to the chart, keeping its place
   * inside the sector (debug and scripted jumps; the stick moves it a pixel at a time in flyLoop).
   * It stays put while hyperwarp is engaged (R: SELECTWARP).
   */
  private moveChartCursor(dx: number, dy: number): void {
    if (this.isHyperwarping) return;
    const c = this.chartCursor;
    this.hyperwarp.setArrivalSector(
      Math.max(0, Math.min(GALAXY_COLUMNS - 1, c.x + dx)),
      Math.max(0, Math.min(GALAXY_ROWS - 1, c.y + dy))
    );
    this.chartCursorMover.reset();
    this.renderChart();
  }

  /**
   * End the mission and rate it (§14, §17.10). The first outcome wins.
   */
  private endMission(outcome: MissionOutcome): void {
    if (this.gameState.missionOutcome) return;
    this.gameState.score = this.missionScore.score;
    this.gameState.missionOutcome = outcome;
    const rating = rateMission(this.gameState.difficulty, outcome, this.missionScore.score);
    this.gameState.rating = rating;
    this.gameState.isVictory = outcome === 'complete';
    this.gameState.isGameOver = true;
    this.debrief = buildDebrief({
      rating,
      score: this.missionScore,
      energyUnits: this.energy.unitsUsed,
      starDate: this.clock.starDate,
    });
    // R: GAMEOVER — the game drops into demo mode (front view) and the end sequence starts with
    // its blank title-line segment. Each ending has its own picture meanwhile (sim/endSequence.ts):
    // our ship's or the last Zylon's explosion plays out, the engines stop on a failed mission,
    // and a destroyed ship hides the panel and flashes the screen. Bend 6: the words then print
    // on the debrief teletype instead of the title line, followed by the score, so they show once.
    const ending = new EndSequence(outcome);
    this.ending = ending;
    this.phase = 'ending';
    this.pause.resume();
    this.audio.setPaused(false);
    this.pauseOverlay.hide();
    const speedKey = this.gameState.targetEngineSpeed;
    // GAMEOVER keeps the sector: the Zylons, their torpedo or a meteor fly on (demoLoop).
    this.enterDemoFlight(true);
    this.zylons.gameOver();
    this.gameState.targetEngineSpeed = ending.style.stopEngines ? 0 : speedKey;
    this.hitFlash = ending.style.flashLoops;
    this.controlPanel.title.clear();
    this.controlPanel.setTitle(endSequencePhrase(outcome, []).slice(0, 1));
  }

  /**
   * The front view, no hyperwarp, no panel: the ship just cruises (§17.11). The attract mode
   * starts in an empty sector; a game over keeps the sector's objects flying (`keepSector`).
   */
  private enterDemoFlight(keepSector = false): void {
    this.switchView(ViewMode.FRONT);
    this.galacticChart.hide();
    if (keepSector) this.docking.reset();
    else this.clearSectorContents();
    this.hyperwarp = new Hyperwarp();
    this.starfield.clearTrails();
    this.redAlertLife = 0;
    this.hitFlash = 0;
    this.attackComputer.reset();
    this.gameState.attackComputerOn = false;
    this.gameState.shieldsActive = false;
    this.gameState.targetEngineSpeed = DEMO_SPEED_KEY;
    this.debugStick = null;
    this.debugChartStick = null;
    // The demo flight is quiet: engines off, beeps and the whoosh cut; an explosion (our ship's,
    // or the last Zylon's) plays out under the end sequence.
    this.audio.engine(0);
    this.audio.stop('beeper');
    this.audio.stop('photon');
  }

  /** Attract mode: the demo flight with `<LEVEL> MISSION` / `STAR RAIDERS` / `COPYRIGHT ATARI 1979` (§17.11). */
  public showAttract(level: MissionLevel): void {
    if (this.phase === 'mission') return;
    this.enterDemoFlight();
    this.teletype = null;
    this.phase = 'attract';
    this.gameState.difficulty = level;
    // Shown now, and queued so it comes back whenever the line goes blank (R: NEWTITLEPHR).
    this.controlPanel.title.clear();
    this.controlPanel.setTitle(attractPhrase(level));
    this.controlPanel.enqueueTitle(attractPhrase(level));
  }

  /** Bend 6: print the debrief on the teletype over the demo flight. */
  public showTeletype(lines: readonly TeletypeLine[]): void {
    this.teletype = new Teletype(lines);
    this.teletypeSounds = [];
  }

  /** A key or tap on the debrief: finish the line, print the rest, or (all printed) 'exit'. */
  public teletypePress(): TeletypePress | null {
    if (!this.teletype) return null;
    const events: TeletypeEvent[] = [];
    const r = this.teletype.press(events);
    this.playTeletype(events);
    return r;
  }

  public get teletypeDone(): boolean {
    return this.teletype?.done ?? false;
  }

  /** Teletype sounds: a chirp per printed character, a soft tick after the key at each line end. */
  private playTeletype(events: readonly TeletypeEvent[]): void {
    for (const e of events) {
      if (this.teletypeSounds.length < 4000) this.teletypeSounds.push({ loop: this.teletype?.loops ?? 0, ...e });
      if (e.type === 'key') this.audio.teletype('teletypeKey', e.ch);
      else this.audio.teletype('teletypeReturn', '', { delay: 0.05 });
    }
  }

  /** Skip the rest of the end sequence (Enter / Space / Esc), except while our ship blows up. */
  public skipEndSequence(): void {
    if (this.phase === 'ending' && (this.ending?.canSkip ?? true)) this.finishEndSequence();
  }

  private finishEndSequence(): void {
    this.phase = 'over';
    this.controlPanel.title.clear();
    if (this.debrief) this.options.onEndSequence?.(this.debrief);
  }

  /**
   * The demo flight: no fleets, no energy, no input. The attract mode's sector is empty and the
   * stars stream by at speed 6; after a game over the sector's Zylons fly on (R: demo mode).
   */
  private demoLoop = (): void => {
    const target = VELOCITY_TAB[this.gameState.targetEngineSpeed];
    this.shipVelocity = approachVelocity(this.shipVelocity, target);
    this.gameState.engineSpeed = keyForVelocity(this.shipVelocity);
    // R: GAMEOVER clears the stick deltas: the ship holds its course while the mission ends.
    const holdCourse = this.phase === 'ending' || this.zylons.explosion !== null;
    const stick = this.debugStick ?? (holdCourse ? STICK_CENTERED : this.autopilot());
    this.stick = stick;
    // Attract mode: "only a starfield will be displayed" (§3). After a game over the Zylons, their
    // torpedo or a meteor and an explosion under way keep flying, with no kills and no fire.
    this.starfield.loop(stick, this.shipVelocity, this.starView(), this.clock.loops & 7);
    this.zylons.demoLoop(stick, this.shipVelocity);
    if (this.hitFlash > 0) this.hitFlash--;
    this.controlPanel.title.loop();
    if (this.phase === 'ending' && this.ending?.loop()) this.finishEndSequence();
  };

  /** Bend: the demo ship cruises straight for 4–10 s, then banks or climbs gently for ½–1½ s. */
  private autopilot(): Stick {
    if (--this.demoStickLoops <= 0) {
      const r = () => this.demoRng();
      if (this.demoStick.x || this.demoStick.y) {
        this.demoStick = STICK_CENTERED;
        this.demoStickLoops = 240 + Math.floor(r() * 360);
      } else {
        const dir = Math.floor(r() * 6);
        // Mostly turns; now and then a climb or a dive.
        this.demoStick = [
          { x: -1, y: 0 },
          { x: 1, y: 0 },
          { x: -1, y: 0 },
          { x: 1, y: 0 },
          { x: 0, y: -1 },
          { x: 0, y: 1 },
        ][dir] as Stick;
        this.demoStickLoops = 30 + Math.floor(r() * 60);
      }
    }
    return this.demoStick;
  }

  /** §3 / §17.11: nine idle minutes abort the mission and go to the attract mode, with no rating. */
  private leaveForIdle(): void {
    this.pause.resume();
    this.audio.setPaused(false);
    this.pauseOverlay.hide();
    this.gameState.missionOutcome = 'aborted';
    this.gameState.isGameOver = true;
    this.phase = 'attract';
    this.enterDemoFlight();
    this.showAttract(this.gameState.difficulty);
    this.options.onIdle?.();
  }

  /** P (§5.11): stop the mission until the stick moves or a key is pressed; bend 7 shows key help. */
  private pauseMission(): void {
    this.pause.pause(this.debugStick ?? this.input.readStick());
    this.pauseOverlay.show();
    this.audio.setPaused(true);
  }

  private resumeFromMenu(): void {
    if (!this.pause.paused) return;
    this.pause.resume();
    this.audio.setPaused(false);
    this.pauseOverlay.hide();
    this.idle.reset();
  }

  private abortFromMenu(): void {
    if (!this.pause.paused) return;
    this.pause.resume();
    this.audio.setPaused(false);
    this.pauseOverlay.hide();
    this.endMission('aborted');
  }

  /** Bend 8: volume and mute from the settings (N, - and =); the pause card shows them. */
  private applySoundSettings(s: Settings): void {
    const changed = s.volume !== this.audio.currentVolume || s.muted !== this.audio.isMuted;
    this.audio.setVolume(s.volume);
    this.audio.setMuted(s.muted);
    if (changed && this.pause.paused) this.pauseOverlay.show();
  }

  /** Play an event panned to where a ship-frame position shows on screen (bend 8). */
  private playAt(event: SoundEvent, at: { x: number; z: number } | null): void {
    this.audio.play(event, { pan: at ? panFor(at.x, at.z, this.gameState.currentView === ViewMode.AFT) : 0 });
  }

  /** The photon whoosh from its barrel: 0 left, 1 right (bend 8). */
  private playPhoton(barrel: number): void {
    this.audio.play('photon', { pan: barrelPan(barrel, this.gameState.currentView === ViewMode.AFT) });
  }

  /** Where the explosion just started (INITEXPL puts its fragments at the object), or null. */
  private explosionPosition(): { x: number; z: number } | null {
    const f = this.zylons.explosion?.fragments[0];
    return f ? { x: f.x, z: f.z } : null;
  }

  /** What the Game is doing now. */
  public get currentPhase(): GamePhase {
    return this.phase;
  }

  public get isPaused(): boolean {
    return this.pause.paused;
  }

  /** The engine speed key chosen (0–9), shown by the touch controls. */
  public get engineKey(): number {
    return this.gameState.targetEngineSpeed;
  }

  /** A touch button: the same action its key sends (bend 1). */
  public pressAction(action: Action): void {
    this.input.push(action);
  }

  /** The on-screen stick (bend 1). */
  public setTouchStick(stick: Stick, analog?: ChartStick): void {
    this.input.setTouchStick(stick, analog);
  }

  /**
   * Ship-frame position (KM) of the object the panel's θ Φ R read, and the target digit after
   * T:/C: (§5.8, §6, §17.2): 0/1 a Zylon ship, 2 the starbase, 3 the hyperwarp marker.
   */
  private trackedPosition(): TrackedPosition | null {
    this.controlPanel.setTrackDigit(this.zylons.trackDigit);
    return this.trackedObject();
  }

  /**
   * GAMELOOP step 24, R: DOCKING (§13, §17.9). Orbit needs the starbase between the cross hairs
   * (sitting just above the horizontal one), in front and closer than 512 KM, and speed 0 now and
   * chosen. Moving the stick (outside the Galactic Chart, where it only moves the cursor) breaks
   * it: during docking that is DOCKING ABORTED (§13 step 6).
   */
  private dockingLoop(stick: Stick): void {
    const sb = this.zylons.starbase;
    if (!sb.alive) {
      this.docking.reset();
      return;
    }
    const view = this.gameState.currentView;
    const stickMoved = view !== ViewMode.GALACTIC_CHART && (stick.x !== 0 || stick.y !== 0);
    const events: DockEvent[] = stickMoved ? this.docking.interrupt() : [];
    const inPosition =
      !stickMoved &&
      inOrbitPosition({
        starbase: sb,
        velocity: this.shipVelocity,
        newVelocity: VELOCITY_TAB[this.gameState.targetEngineSpeed],
        aft: view === ViewMode.AFT,
      });
    const vessel = this.zylons.vessel;
    events.push(
      ...this.docking.loop({
        inPosition,
        titleHidden: this.controlPanel.title.current === null,
        vesselBehind: vessel.alive && vessel.z < 0,
      })
    );
    for (const e of events) this.dockEvent(e);
  }

  /** React to one docking event (§13, §17.9; R: DOCKING). */
  private dockEvent(e: DockEvent): void {
    switch (e) {
      case 'orbitEstablished':
        this.controlPanel.setTitle(PHRASE.ORBIT_ESTABLISHED); // then STANDBY
        break;
      case 'holdTitle':
        // R: NEWTITLEPHR := 0 — no queued phrase (repeating damage reports stop) while in orbit.
        this.controlPanel.title.clearQueue();
        break;
      case 'launchVessel':
        this.zylons.launchVessel();
        break;
      case 'transferComplete':
        // ACKNOWLEDGE beep, TRANSFER COMPLETE, all six subsystems repaired, ENERGY 9999.
        this.audio.play('acknowledge');
        this.controlPanel.setTitle(PHRASE.TRANSFER_COMPLETE);
        this.hintProgress.dockings++;
        this.repairAll();
        this.energy.refill();
        this.zylons.returnVessel();
        this.attackComputer.reset(); // R: JMP UPDSCREEN
        break;
      case 'aborted':
        this.controlPanel.setTitle(PHRASE.DOCKING_ABORTED);
        this.zylons.recallVessel();
        break;
    }
  }

  /**
   * Our photon destroyed the starbase (§14.1, §17.7, §17.10; R: COLLISION): −3, the starbase is
   * gone from the galaxy and the chart, and it explodes with the shield-explosion noise.
   */
  private starbaseShot(): void {
    this.playAt('shieldExplosion', this.explosionPosition() ?? this.zylons.starbase);
    this.missionScore.starbaseShotByYou();
    this.galaxy.removeStarbase(this.gameState.sectorX, this.gameState.sectorY);
    this.docking.reset();
    this.radioFeed.sync(this.gameState.damage.radio);
    this.renderChart();
  }

  private checkGameState(): void {
    // Mission complete: all Zylons destroyed (§1, §17.10)
    if (this.phase === 'mission' && this.galaxy.zylonsLeft <= 0) this.endMission('complete');
    // Losing every starbase does not end the game (§17.4). Zero energy ends it from sim/energy.ts.
  }

  /**
   * R: DAMAGE — DAMAGE CONTROL now; the subsystem phrase waits in the queue and repeats until
   * docking; the damage-report beep (§7, §17.3).
   */
  private reportDamage(system: Subsystem, status: 'damaged' | 'destroyed'): void {
    this.damageControl.report(system, status);
    this.radioFeed.sync(this.gameState.damage.radio);
  }

  /**
   * Repair all six subsystems. Docking (TRANSFER COMPLETE) is the only repair (§13, §17.9);
   * Phase 10's docking sequence calls this.
   */
  public repairAll(): void {
    this.damageControl.repairAll();
    this.radioFeed.sync(this.gameState.damage.radio);
    this.renderChart();
  }

  /**
   * R: KEYBOARD 'H' — engage hyperwarp toward the chart's destination dot (§9, §17.5). The
   * ROM never refuses a jump for lack of energy: hyperspace drains 10 per loop and can run the
   * tank dry. A jump within the sector (the dot on our own sector) costs 100, as in §12.3.
   */
  private engageHyperwarp(): void {
    if (!this.hyperwarp.engage(this.gameState.difficulty)) return;
    this.starfield.clearTrails();
    this.controlPanel.setTitle(PHRASE.HYPERWARP_ENGAGED);
  }

  /** R: ABORTWARP — a 0–9 key while hyperwarp is engaged: −100, HYPERWARP ABORTED, stop (§9). */
  private abortHyperwarp(): void {
    const phase = this.hyperwarp.phase;
    if (!this.hyperwarp.abort()) return;
    this.energy.abortHyperwarp();
    this.endWarp();
    this.controlPanel.setTitle(PHRASE.HYPERWARP_ABORTED);
    // Aborted in hyperspace: we are still in the departure sector, whose ships were cleared.
    if (phase === 'hyperspace') this.spawnSectorContents();
  }

  /** R: ENDWARP + CLEANUPWARP — engines stopped, trails gone. */
  private endWarp(): void {
    this.gameState.targetEngineSpeed = 0;
    this.starfield.clearTrails();
    if (this.zylons.trackDigit === 3) this.zylons.trackDigit = 0;
  }

  /** React to one hyperwarp event (§9, §17.5). */
  private warpEvent(e: WarpEvent): void {
    switch (e.type) {
      case 'trail':
        this.starfield.addTrail();
        break;
      case 'hyperspace':
        // CLEANUPWARP: the sector's ships, shots and explosion are gone; T back to 0.
        this.gameState.targetEngineSpeed = 0;
        this.starfield.clearTrails();
        this.clearSectorContents();
        this.zylons.trackDigit = 0;
        this.audio.play('hyperwarpTransit');
        this.controlPanel.setTitle(PHRASE.HYPERSPACE);
        break;
      case 'charge':
        this.energy.hyperspaceLoop(); // −10 per hyperspace loop
        break;
      case 'complete':
        this.arrive(e.sector.x, e.sector.y, e.vicinityIndex);
        break;
    }
  }

  /**
   * DECELERATION (R: HYPERWARP SKIP069): HYPERWARP COMPLETE, the engines stop, the arrival sector
   * becomes ours with its vicinity mask, and a Zylon sector flashes RED ALERT for 255 loops.
   */
  private arrive(x: number, y: number, vicinityIndex: number): void {
    this.controlPanel.setTitle(PHRASE.HYPERWARP_COMPLETE);
    this.hintProgress.warps++;
    this.endWarp();
    this.gameState.sectorX = x;
    this.gameState.sectorY = y;
    // §17.5: landing nearer the sector's vertical middle keeps the targets closer.
    this.zylons.vicinityMask = VICINITY_MASK_TABLE[vicinityIndex];
    this.spawnSectorContents();
    if (this.galaxy.zylonsAt(x, y) > 0 && !this.galaxy.hasStarbase(x, y)) {
      this.redAlertLife = RED_ALERT_LOOPS;
      this.controlPanel.setTitle(PHRASE.RED_ALERT);
      this.audio.play('redAlert');
    }
  }

  /** One key press or button (edge-triggered, from the input queue). */
  private handleAction(action: Action): void {
    const view = this.gameState.currentView;
    // §13 step 6: any key but G during docking gives DOCKING ABORTED (the chart's cursor keys
    // are the stick there, which does not turn the ship). The key does its usual job first, so
    // DOCKING ABORTED is the message left on the title line.
    const chartStick = view === ViewMode.GALACTIC_CHART && action.startsWith('STICK_');
    const aborts = this.docking.active && action !== 'CHART' && action !== 'PAUSE' && !chartStick;
    if (!aborts && action === 'SPEED_0') this.docking.retry(); // "retrace the steps": 0 again may dock again
    this.doAction(action, view);
    if (aborts) for (const e of this.docking.interrupt()) this.dockEvent(e);
  }

  private doAction(action: Action, view: ViewMode): void {
    if (action.startsWith('SPEED_')) {
      // R: KEYBOARD — 0–9 aborts an engaged hyperwarp instead of setting the speed (§9).
      if (this.isHyperwarping) this.abortHyperwarp();
      else this.setEngineSpeed(Number(action.slice(6)));
      return;
    }
    switch (action) {
      case 'FRONT':
        return this.switchView(ViewMode.FRONT);
      case 'AFT':
        return this.switchView(ViewMode.AFT);
      case 'CHART':
        return this.switchView(ViewMode.GALACTIC_CHART);
      case 'LRS':
        return this.switchView(ViewMode.LONG_RANGE_SCAN);
      case 'STICK_LEFT':
      case 'STICK_RIGHT':
      case 'STICK_FORWARD':
      case 'STICK_BACK':
        // The chart cursor follows the held stick every loop (flyLoop, R: SELECTWARP), not presses.
        return;
      case 'HYPERWARP':
        // §9: "Make sure you are in the front view (F), then press H."
        if (view === ViewMode.FRONT) this.engageHyperwarp();
        return;
      // R: the T, S and C keys toggle their switch whatever the damage and say ON or OFF.
      case 'SHIELDS':
        // Damaged or destroyed shields can be switched on; then the panel turns orange (§17.3).
        this.gameState.shieldsActive = !this.gameState.shieldsActive;
        this.attackComputer.reset(); // R: UPDSCREEN clears the playfield
        this.controlPanel.setTitle(this.gameState.shieldsActive ? PHRASE.SHIELDS_ON : PHRASE.SHIELDS_OFF);
        this.audio.play('acknowledge'); // §17.12: C, S, T acknowledge
        return;
      case 'COMPUTER':
        // §5.3, §11: C toggles the attack computer: cross hairs, and the display in the Front view.
        this.gameState.attackComputerOn = !this.gameState.attackComputerOn;
        this.attackComputer.reset();
        this.controlPanel.setTitle(this.gameState.attackComputerOn ? PHRASE.ATTACK_COMPUTER_ON : PHRASE.ATTACK_COMPUTER_OFF);
        this.audio.play('acknowledge');
        return;
      case 'FIRE':
        this.fireTorpedo();
        return;
      case 'TRACKING':
        // §5.10: the panel's T: becomes C: while on, and the view follows the target (computerLoop).
        this.gameState.trackingComputerOn = !this.gameState.trackingComputerOn;
        this.attackComputer.reset();
        this.controlPanel.setTitle(this.gameState.trackingComputerOn ? PHRASE.COMPUTER_TRACKING_ON : PHRASE.TRACKING_OFF);
        this.audio.play('acknowledge');
        return;
      case 'MANUAL_TARGET':
        // §5.8: M switches the target between 0 and 1 (from 2 or 3 too; a starbase sector sets 2 again).
        this.zylons.toggleTarget();
        return;
      case 'PAUSE':
        // §5.11: works at any time, hyperwarp included.
        this.pauseMission();
        return;
      case 'ABORT': // only from the pause menu; otherwise an unknown key
      case 'UNKNOWN':
        // §17.11: a key the game does not use.
        this.controlPanel.setTitle(PHRASE.WHATS_WRONG);
        return;
    }
  }

  /**
   * Switch to a different view
   */
  private switchView(view: ViewMode): void {
    if (this.gameState.currentView === view) return;
    const before = this.starView();

    this.galacticChart.hide();
    this.gameState.currentView = view;
    this.attackComputer.reset(); // R: SETVIEW → UPDSCREEN clears the playfield and the lock

    if (view === ViewMode.GALACTIC_CHART) {
      this.galacticChart.show();
      this.renderChart();
    }

    // Front ↔ aft ↔ scan: a fresh field for the new view (R: SETVIEW → INITPOSVEC).
    if (this.starView() !== before) this.starfield.resetFor(this.starView());
    this.scanPicture = null;
  }

  /**
   * TRIGGER (§17.6, §17.7): one photon per press, from alternating barrels; a barrel refires
   * after 23 loops; −10 energy each. In full lock-on (all three marker pairs) the torpedoes home
   * in and the second one fires by itself; without it the markers hide for 12 display cycles.
   * Shields never block firing (the manual has no such rule).
   */
  private fireTorpedo(): void {
    const locked = this.computerWorking() && this.attackComputer.inLockOn;
    const result = this.zylons.fire(this.simView(), this.gameState.damage.photons, this.isHyperwarping, locked);
    if (result === 'blocked') return;
    const barrel = this.zylons.barrel;
    this.attackComputer.triggered();
    if (result !== 'launched') return;
    this.energy.firePhoton(); // §12.1: −10 per photon
    this.playPhoton(barrel);
  }

  /** A speed key 0–9 (§5.1); destroyed engines cap it at key 5 (§17.3, R: KEYBOARD L7202). */
  private setEngineSpeed(speed: number): void {
    this.gameState.targetEngineSpeed = engineKeyFor(speed, this.gameState.damage.engines);
  }

  /** The panel as drawn now; V shows ∞ in hyperspace (§17.2). */
  private panelData() {
    return this.controlPanel.panelData(this.shipVelocity, this.hyperwarp.phase === 'hyperspace');
  }

  /** What the renderer draws for the Front/Aft views this frame. */
  private spaceFrame(): SpaceFrame {
    const objects: SpaceObject[] = [];
    const z = this.zylons;
    for (const sh of z.ships) if (sh.alive) objects.push({ kind: sh.type, x: sh.x, y: sh.y, z: sh.z });
    if (z.pl2.life > 0) objects.push({ kind: z.pl2.kind === 'meteor' ? 'meteor' : 'zylonTorpedo', x: z.pl2.x, y: z.pl2.y, z: z.pl2.z });
    for (const p of z.photons) if (p.life > 0) objects.push({ kind: 'photon', x: p.x, y: p.y, z: p.z });
    if (z.starbase.alive) objects.push({ kind: 'starbase', x: z.starbase.x, y: z.starbase.y, z: z.starbase.z });
    if (z.vessel.alive) objects.push({ kind: 'transferVessel', x: z.vessel.x, y: z.vessel.y, z: z.vessel.z });
    const warp = this.hyperwarp;
    if (warp.markerShown) objects.push({ kind: 'warpMarker', x: warp.marker.x, y: warp.marker.y, z: warp.marker.z });

    return {
      view: this.spaceView(),
      // R: GAMELOOP "Skip during hyperspace": no stars drawn in hyperspace (§17.5).
      stars: warp.phase === 'hyperspace' ? [] : this.starfield.all,
      objects,
      fragments: visibleFragments(z.explosion),
      count256: this.controlPanel.colors.count256,
      crosshair: this.crosshairShown(),
      attackComputer: this.attackDisplay(),
      shields: this.phase === 'mission' && this.controlPanel.colors.shieldsUp, // the demo flight has no shields
      redAlertLife: this.redAlertLife,
      hitFlash: this.hitFlash,
      shipDestroyed: this.phase === 'ending' && this.ending?.outcome === 'destroyed',
      title: this.controlPanel.titleText(),
      teletype: this.teletype?.view() ?? null,
      // §17.11: the demo flight has no control panel; only a destroyed ship hides it during the
      // end sequence (R: MODDLST in GAMELOOP step 27), the other endings keep it until the debrief.
      panel: this.phase === 'mission' || (this.phase === 'ending' && this.ending?.style.panel) ? this.panelData() : null,
    };
  }

  /**
   * Cross hairs: the attack computer's (§5.3). Bend (§9 diagram): while the hyperwarp marker
   * is up they show even with C off, so the marker always sits "between the cross hairs" as
   * the manual draws it; a destroyed computer still takes them away (§7).
   */
  private crosshairShown(): boolean {
    if (this.computerWorking()) return true;
    return this.hyperwarp.markerShown && computerFunctions(this.gameState.damage.computer);
  }

  /** The Attack Computer Display: Front view only, computer on and not destroyed (§5.3, §11). */
  private attackDisplay(): AttackDisplay | null {
    if (!this.computerWorking() || this.gameState.currentView !== ViewMode.FRONT) return null;
    return this.attackComputer.display();
  }

  /**
   * Debug controls for the ?debug=1 hook (window.__sr). Not used in normal play.
   * step() switches the game to manual stepping: the requestAnimationFrame loop
   * stops and each step runs one fixed 1/60 s update plus a render.
   */
  public createDebugApi(): GameDebugApi {
    const DT = 1 / 60;
    const frame = () => {
      this.update(DT);
      this.render();
    };

    return {
      state: () => ({
        ...JSON.parse(JSON.stringify(this.gameState)),
        loops: this.clock.loops,
        starDateTicks: this.clock.starDateTicks,
        fleetMoveTicks: this.clock.fleetMoveTicks,
        isHyperwarping: this.isHyperwarping,
        warpPhase: this.hyperwarp.phase,
        isDocking: this.docking.active,
        dockState: this.docking.state,
        enemiesInSector: this.zylons.liveShips,
        starbaseInSector: this.zylons.starbase.alive,
        remainingEnemies: this.galaxy.zylonsLeft,
        starbasesLeft: this.galaxy.starbasesLeft,
        hunted: this.galaxy.hunted,
        surround: this.galaxy.surround,
        galaxyMoveTicks: this.galaxy.moveTicks,
        chartCursor: this.chartCursor,
        chartCursorPoint: { ...this.hyperwarp.arrival },
        chartWarpEnergy: this.hyperwarp.chartWarpEnergy,
        chartTitle: this.galacticChart.visible ? this.controlPanel.titleText().trim() || MSG.GALACTIC_CHART : null,
        chartRenders: this.galacticChart.renders,
        manualStepping: !this.gameLoop.running,
        phase: this.phase,
        paused: this.pause.paused,
        hint: this.tutorial.lines,
        idleLoops: this.idle.loops,
        debrief: this.debrief ? { lines: this.debrief.lines, total: this.debrief.total } : null,
        teletype: this.teletype
          ? (() => {
              const v = this.teletype.view();
              return {
                all: this.teletype.lines.map(lineText),
                current: this.teletype.currentLine,
                done: v.done,
                shown: v.lines.map((l) => ({ text: lineText(l.spans).slice(0, l.shown), row: l.row, fade: l.fade })),
                cursor: v.cursor,
                loops: this.teletype.loops,
              };
            })()
          : null,
        // The last debrief's teletype sounds by teletype loop (kept after it closes, for recordings).
        teletypeSounds: this.teletypeSounds,
        shipVelocity: this.shipVelocity,
        stick: this.stick,
        redAlertLife: this.redAlertLife,
        starCount: this.starfield.stars.length,
        title: this.controlPanel.titleText(),
        titleLife: this.controlPanel.title.lifeLeft,
        titleQueued: this.controlPanel.title.pending?.map((seg) => seg.text) ?? null,
        panel: this.panelData(),
        count256: this.controlPanel.colors.count256,
        settings: { ...getSettings() },
      }),
      galaxy: () => this.galaxy.sectors().map((s) => ({ ...s })),
      teleport: (x: number, y: number) => {
        this.clearSectorContents();
        this.gameState.sectorX = x;
        this.gameState.sectorY = y;
        this.hyperwarp.setDepartureSector(x, y);
        this.spawnSectorContents();
      },
      spawn: (type: DebugSpawnType, distance = 4096, x = 0, y = 0) => {
        if (type === 'starbase') {
          this.zylons.setStarbase({ x, y, z: distance });
          return;
        }
        this.zylons.spawn(type, { x, y, z: distance });
      },
      setView: (view: ViewMode) => this.switchView(view),
      step: (n = 1) => {
        this.gameLoop.stop();
        for (let i = 0; i < n; i++) frame();
      },
      resume: () => this.gameLoop.start(),
      hyperwarp: (x: number, y: number) => {
        // As the manual does it: dot on the chart, then F, then H (§9).
        this.moveChartCursor(x - this.chartCursor.x, y - this.chartCursor.y);
        this.switchView(ViewMode.FRONT);
        this.engageHyperwarp();
      },
      warp: () => {
        const w = this.hyperwarp;
        return JSON.parse(
          JSON.stringify({
            phase: w.phase,
            departure: w.departure,
            arrival: w.arrival,
            chosen: w.chosen,
            arrivalSector: w.arrivalSector,
            warpEnergy: w.warpEnergy,
            veerMask: w.veerMask,
            charges: w.charges,
            marker: w.marker,
            markerShown: w.markerShown,
            trailStars: this.starfield.trails.length,
            velocityBoost: w.velocityBoost,
            transitBeeps: this.audio.counts.hyperwarpTransit,
            redAlertBeeps: this.audio.counts.redAlert,
          })
        );
      },
      dock: () => {
        // A starbase 300 KM ahead, 40 KM above the axis (centred, sitting on the cross hair),
        // engines stopped: the next loop establishes the orbit.
        this.zylons.setStarbase({ x: 0, y: 40, z: 300 });
        this.gameState.engineSpeed = 0;
        this.gameState.targetEngineSpeed = 0;
        this.shipVelocity = 0;
        this.docking.retry();
      },
      starbase: () => {
        const z = this.zylons;
        return JSON.parse(
          JSON.stringify({
            starbase: z.starbase,
            vessel: z.vessel,
            dockState: z.starbase.alive ? this.docking.state : 'none',
            interrupted: this.docking.interrupted,
            inPosition:
              z.starbase.alive &&
              inOrbitPosition({
                starbase: z.starbase,
                velocity: this.shipVelocity,
                newVelocity: VELOCITY_TAB[this.gameState.targetEngineSpeed],
                aft: this.gameState.currentView === ViewMode.AFT,
              }),
            starbaseHere: this.galaxy.hasStarbase(this.gameState.sectorX, this.gameState.sectorY),
            starbasesShot: this.missionScore.starbasesShotByYou,
            score: this.missionScore.score,
          })
        );
      },
      setEnergy: (units: number) => {
        this.gameState.energy = Math.max(0, Math.floor(units));
      },
      setSpeed: (key: number) => this.setEngineSpeed(key),
      setShields: (on: boolean) => {
        this.gameState.shieldsActive = on;
      },
      setDamage: (system: Subsystem, status: SubsystemStatus) => {
        this.damageControl.force(system, status);
        this.radioFeed.sync(this.gameState.damage.radio);
        this.renderChart();
      },
      damageReport: (system: Subsystem, status: 'damaged' | 'destroyed') => {
        this.reportDamage(system, status);
        this.renderChart();
      },
      damage: () => {
        const d = this.gameState.damage;
        const bits: Record<string, number> = {};
        for (const [sys, st] of Object.entries(d)) bits[sys] = STATUS_BITS[st];
        return {
          status: this.damageControl.snapshot(),
          bits,
          reports: this.damageControl.reports,
          beeps: this.audio.counts.damageReport,
          effects: {
            photonBarrels: d.photons === 'ok' ? 2 : d.photons === 'damaged' ? 1 : 0,
            speedJitter: d.engines !== 'ok',
            maxSpeedKey: engineKeyFor(9, d.engines),
            shieldsFlicker: d.shields === 'damaged',
            shieldsAlwaysOff: d.shields === 'destroyed',
            readoutsLive: computerReadoutsLive(d.computer),
            crosshairs: computerFunctions(d.computer),
            scan: scanState(d.sectorScan, d.computer),
            chartLive: this.radioFeed.radio === 'ok',
            radioMessages: this.radioFeed.relaysMessages,
          },
        };
      },
      repairAll: () => this.repairAll(),
      scan: () => {
        const d = this.gameState.damage;
        const p = this.scanPicture;
        return {
          scan: scanState(d.sectorScan, d.computer),
          shown: p !== null,
          ship: p?.ship ?? false,
          blips: p?.blips.map((b) => ({ kind: b.kind, x: b.x, z: b.z, col: b.col + 3, row: b.line / 2 + 1, color: b.color })) ?? [],
          stars: p?.stars ?? 0,
          pixels: p?.pixels.length ?? 0,
        };
      },
      setKills: (n: number) => {
        this.gameState.enemiesDestroyed = Math.max(0, Math.floor(n));
      },
      moveCursor: (x: number, y: number) => this.moveChartCursor(x - this.chartCursor.x, y - this.chartCursor.y),
      surround: () => {
        const base = this.galaxy.debugSurround({ x: this.gameState.sectorX, y: this.gameState.sectorY });
        this.renderChart();
        return base;
      },
      toFleetTick: (n = 1) => {
        // Run whole updates (no rendering) up to the n-th next fleet move tick, then render.
        this.gameLoop.stop();
        const target = this.clock.fleetMoveTicks + n;
        let frames = 0;
        while (this.clock.fleetMoveTicks < target && !this.gameState.isGameOver && frames < 200000) {
          this.update(DT);
          frames++;
        }
        this.render();
        return frames;
      },
      killSector: () => {
        // Destroy every Zylon of this sector (live or still to come) through the kill path.
        let n = 0;
        this.zylons.ships.forEach((s, slot) => {
          if (!s.alive) return;
          this.zylons.destroyShip(slot);
          this.zylonKilled(s.debug);
          if (!s.debug) n++;
        });
        while (!this.gameState.isGameOver && this.galaxy.zylonsAt(this.gameState.sectorX, this.gameState.sectorY) > 0) {
          this.zylonKilled(false);
          n++;
        }
        return n;
      },
      stick: (x: number, y: number) => {
        const d = (v: number) => (v > 0 ? 1 : v < 0 ? -1 : 0) as -1 | 0 | 1;
        this.debugStick = x || y ? { x: d(x), y: d(y) } : null;
      },
      chartStick: (x: number, y: number) => {
        this.debugChartStick = x || y ? { x, y } : null;
      },
      cursorPoint: (col: number, row: number) => {
        if (this.isHyperwarping) return;
        this.hyperwarp.arrival = { col: col & 0x7f, row: row & 0x7f };
        this.chartCursorMover.reset();
        this.renderChart();
      },
      press: (action: Action) => this.input.push(action),
      settings: (patch?: Partial<Settings>) => ({ ...(patch ? updateSettings(patch) : getSettings()) }),
      redAlert: (loops = RED_ALERT_LOOPS) => {
        this.redAlertLife = loops;
        if (loops > 0) this.controlPanel.setTitle(PHRASE.RED_ALERT);
      },
      stars: () =>
        this.starfield.stars.map((s) => ({
          x: s.x,
          y: s.y,
          z: s.z,
          col: s.pixel?.col ?? null,
          row: s.pixel?.row ?? null,
          color: s.color,
        })),
      zylons: () => {
        const z = this.zylons;
        return JSON.parse(
          JSON.stringify({
            ships: z.ships,
            starbase: z.starbase,
            pl2: z.pl2,
            photons: z.photons,
            barrel: z.barrel,
            trackDigit: z.trackDigit,
            homing: z.homing,
            homingTarget: z.homingTarget,
            vicinityMask: z.vicinityMask,
            explosionLife: z.explosion?.life ?? 0,
          })
        );
      },
      attack: () => {
        const a = this.attackComputer;
        return {
          shown: this.attackDisplay() !== null,
          cycle: a.cycle,
          blipCol: a.blipCol,
          blipRow: a.blipRow,
          blipRows: a.blipRows,
          marks: a.marks,
          inLockOn: a.inLockOn,
          lockOnLife: a.lockOnLife,
          trackDigit: this.zylons.trackDigit,
          target: this.trackedObject(),
        };
      },
      setIdle: (loops: number) => {
        this.idle.reset();
        this.idle.loops = Math.max(0, Math.floor(loops));
      },
      pause: () => {
        if (this.phase === 'mission' && !this.pause.paused) this.pauseMission();
      },
      abort: () => {
        if (this.phase === 'mission') this.endMission('aborted');
      },
      audio: () => {
        const ctx = this.audio.context;
        return JSON.parse(
          JSON.stringify({
            state: ctx ? (ctx as AudioContext).state ?? 'offline' : 'locked',
            contextsCreated: this.audio.contextsCreated,
            volume: this.audio.currentVolume,
            muted: this.audio.isMuted,
            engine: this.audio.engineLevel,
            voices: this.audio.voices(),
            counts: this.audio.counts,
            log: this.audio.log,
          })
        );
      },
      meteor: (x: number, y: number, z: number) => {
        const p = this.zylons.pl2;
        Object.assign(p, { kind: 'meteor', life: 60, x, y, z, vel: { x: 0, y: 0, z: -8 } });
      },
      /** A Zylon torpedo launched at us from (x, y, z) KM: life 62, z-velocity −80 (R: MANEUVER L5838). */
      torpedo: (x = 0, y = 0, z = 3072) => {
        const p = this.zylons.pl2;
        Object.assign(p, { kind: 'torpedo', life: 62, x, y, z, vel: { x: 0, y: 0, z: z >= 0 ? -80 : 80 } });
      },
      ending: () =>
        this.ending && {
          outcome: this.ending.outcome,
          loops: this.ending.loops,
          done: this.ending.done,
          phase: this.phase,
          hitFlash: this.hitFlash,
          explosionLife: this.zylons.explosion?.life ?? 0,
          fragments: visibleFragments(this.zylons.explosion).length,
          panel: this.spaceFrame().panel !== null,
          velocity: this.shipVelocity,
        },
    };
  }

  /**
   * Render the Front/Aft views or the Long-Range Scan (the chart draws itself over the screen).
   */
  private render = (): void => {
    if (this.gameState.currentView === ViewMode.LONG_RANGE_SCAN) {
      this.scanPicture ??= this.buildScanPicture();
      this.renderer.renderScan({
        picture: this.scanPicture,
        shields: this.controlPanel.colors.shieldsUp,
        redAlertLife: this.redAlertLife,
        hitFlash: this.hitFlash,
        panel: this.panelData(),
      });
      return;
    }
    this.renderer.render(this.spaceFrame());
  };

  /**
   * Clean up resources
   */
  public dispose(): void {
    this.gameLoop.stop();
    this.unsubscribeSettings();
    this.input.dispose();
    this.controlPanel.dispose();
    this.galacticChart.dispose();
    this.tutorial.dispose();
    this.pauseOverlay.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    this.zylons.clear();
  }
}
