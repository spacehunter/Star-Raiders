/**
 * The on-screen sequence of each mission ending, from the ROM's game-over paths (MANUAL_SPEC
 * §17.7, §17.10; R: GAMELOOP step 27 L3930, GAMEOVER/GAMEOVER2 L7434, DECENERGY L9883,
 * VBIHNDLR L4051, FLUSHGAMELOOP L8842), checked against frames of the cartridge in atari800.
 *
 *   destroyed   A Zylon torpedo hit with the shields down. Front view; the Control Panel is
 *               hidden (MODDLST) and the playfield cleared (CLRPLAYFIELD); the engines shut down;
 *               the torpedo explodes on us (INITEXPL at PLAYER2: 32 fragments, 128 loops) and
 *               HITBADNESS $FF makes the VBI load a fully random BACKGROUND colour every frame
 *               until the explosion's life falls under 112 (17 loops). The starship explosion
 *               noise plays (NOISEHITLIFE 64 TICKs over the shield explosion).
 *   zeroEnergy  The ENERGY readout blanks, front view, the engines shut down; the panel stays.
 *   complete    GAMEOVER2 only: the last Zylon's explosion plays out, the ship keeps its speed
 *               and the panel stays.
 *   aborted     Not in the ROM (bend 7's pause-menu abort): handled like zero energy.
 *
 * Every ending then shows a blank title segment ($23/$31/$3F) for 61 loops before the first word
 * (STAR FLEET TO); bend 6 prints the words on the debrief teletype, so the teletype starts there.
 */
import type { MissionOutcome } from '../rules/rating';

export interface EndingStyle {
  /** The Control Panel stays on screen during the end sequence (only MODDLST hides it). */
  panel: boolean;
  /** GAMEOVER: NEWVELOCITY := 0. GAMEOVER2 (mission complete) leaves the engines alone. */
  stopEngines: boolean;
  /** Loops of the fully random background (HITBADNESS $FF). */
  flashLoops: number;
  /** A key or tap may cut the sequence short (never while our ship blows up). */
  skippable: boolean;
}

/**
 * R: HITBADNESS is set in the hit loop and reset by the FLUSHGAMELOOP that finds EXPLLIFE under
 * 112, 17 loops later (atari800: the background flashes over loops 1–17 after the hit).
 */
export const DESTROYED_FLASH_LOOPS = 17;

/**
 * Loops from the game over to the first word of the end message: the blank segment's 60-loop
 * TITLELIFE plus the loop that loads it (measured in atari800: loop 61 for both the destroyed and
 * the zero-energy endings).
 */
export const END_LEAD_LOOPS = 61;

export function endingStyle(outcome: MissionOutcome): EndingStyle {
  switch (outcome) {
    case 'destroyed':
      return { panel: false, stopEngines: true, flashLoops: DESTROYED_FLASH_LOOPS, skippable: false };
    case 'complete':
      return { panel: true, stopEngines: false, flashLoops: 0, skippable: true };
    case 'zeroEnergy':
    case 'aborted':
      return { panel: true, stopEngines: true, flashLoops: 0, skippable: true };
  }
}

/**
 * Frames per game loop the cartridge takes while an explosion's 32 fragments are drawn (measured
 * in atari800, NTSC, ship destroyed): about 2.1 while the background flashes (EXPLLIFE ≥ 112),
 * about 1.7 for the rest of the explosion, 1 otherwise. The remake slows its loops by the same
 * amount during the end sequence, so the flash and the explosion last as long as on the 800.
 */
export const ROM_FRAMES_PER_LOOP_FLASH = 2.1;
export const ROM_FRAMES_PER_LOOP_EXPLOSION = 1.7;

/** Fraction of the normal 60 loops/s to run at, given the explosion's remaining life (0 = none). */
export function endingLoopRate(explosionLife: number): number {
  if (explosionLife >= 112) return 1 / ROM_FRAMES_PER_LOOP_FLASH;
  if (explosionLife > 0) return 1 / ROM_FRAMES_PER_LOOP_EXPLOSION;
  return 1;
}

/** One mission ending, loop by loop, until the debrief may start. */
export class EndSequence {
  public readonly style: EndingStyle;
  /** Loops since the game over. */
  public loops = 0;

  public readonly outcome: MissionOutcome;

  constructor(outcome: MissionOutcome) {
    this.outcome = outcome;
    this.style = endingStyle(outcome);
  }

  /** One loop of the end sequence; true once the debrief may start. */
  loop(): boolean {
    this.loops++;
    return this.done;
  }

  /** The blank lead is over: the words (the debrief teletype) come next. */
  get done(): boolean {
    return this.loops >= END_LEAD_LOOPS;
  }

  get canSkip(): boolean {
    return this.style.skippable;
  }
}
