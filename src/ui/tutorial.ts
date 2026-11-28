/**
 * Part 4 bend 5: on NOVICE only, a small optional subtitle under the ROM title line that says
 * what its message means and what to do next. The title line itself keeps the ROM's phrases
 * (MANUAL_SPEC §17.11); facts come from the manual (§5, §9, §13, §15, §17.7–§17.9).
 */
import { MSG } from '../rules/messages';

export type HintView = 'FRONT' | 'AFT' | 'CHART' | 'LRS';

export interface HintContext {
  /** The title-line text now (any spacing), or ''. */
  title: string;
  view: HintView;
  /** Hyperwarps completed this mission. */
  warps: number;
  /** Dockings completed (TRANSFER COMPLETE) this mission. */
  dockings: number;
  /** A starbase is in this sector. */
  starbaseHere: boolean;
  /** Hyperwarp engaged (acceleration, star trails or hyperspace). */
  warping?: boolean;
  /** Zylon ships still in this sector. */
  zylonsHere: number;
  /** Game loops spent so far in the Aft view and in the Long-Range Scan. */
  aftLoops: number;
  lrsLoops: number;
}

/** What each title-line message means (up to two lines of at most HINT_COLUMNS characters). */
export const PHRASE_HINTS: Readonly<Record<string, readonly string[]>> = {
  [MSG.RED_ALERT]: ['ZYLON SHIPS ARE IN THIS SECTOR', 'S SHIELDS UP, C COMPUTER, THEN FIRE'],
  [MSG.SHIELDS_ON]: ['A HIT NOW COSTS ENERGY, NOT YOUR SHIP', 'SHIELDS USE ENERGY ALL THE TIME'],
  [MSG.SHIELDS_OFF]: ['NO SHIELDS: ONE HIT DESTROYS YOUR SHIP'],
  [MSG.ATTACK_COMPUTER_ON]: ['STEER THE BLIP TO THE BOX CENTRE', 'FIRE WHEN ALL LOCK MARKS SHOW'],
  [MSG.ATTACK_COMPUTER_OFF]: ['CROSS HAIRS AND TARGET BOX ARE OFF'],
  [MSG.COMPUTER_TRACKING_ON]: ['THE VIEW NOW FOLLOWS THE TARGET', 'FRONT OR AFT (PANEL SHOWS C:)'],
  [MSG.TRACKING_OFF]: ['YOU CHOOSE THE VIEW AGAIN (F OR A)'],
  [MSG.WHATS_WRONG]: ['THAT KEY DOES NOTHING HERE', 'P SHOWS THE KEYS'],
  [MSG.HYPERWARP_ENGAGED]: ['NOVICE: THE SHIP WARPS BY ITSELF', 'A SPEED KEY ABORTS (100 ENERGY)'],
  [MSG.HYPERSPACE]: ["FLYING TO THE CHART DOT'S SECTOR"],
  [MSG.HYPERWARP_COMPLETE]: ['ARRIVED. G CHECKS THE CHART'],
  [MSG.HYPERWARP_ABORTED]: ['A SPEED KEY STOPPED THE HYPERWARP'],
  [MSG.ORBIT_ESTABLISHED]: ['DOCKING! TOUCH NOTHING BUT G', 'UNTIL TRANSFER COMPLETE'],
  [MSG.STANDBY]: ['A TRANSFER VESSEL IS ON ITS WAY', 'KEEP STILL'],
  [MSG.TRANSFER_COMPLETE]: ['ENERGY FULL, ALL SYSTEMS REPAIRED', 'SAFE TO HYPERWARP AGAIN'],
  [MSG.DOCKING_ABORTED]: ['A KEY OR THE STICK BROKE ORBIT', 'CENTRE THE STARBASE, SPEED 0 AGAIN'],
  [MSG.STARBASE_SURROUNDED]: ['ZYLONS SURROUND A STARBASE (CHART)', 'CLEAR A SECTOR NEXT TO IT IN TIME'],
  [MSG.STARBASE_DESTROYED]: ['ITS DEBRIS MADE TWO MORE ZYLONS'],
};

/** At most this many characters per subtitle line (half-size text: 40 fit across the frame). */
export const HINT_COLUMNS = 38;

/** Loops the Aft-view and scan explanations stay up (10 seconds of each). */
export const VIEW_HINT_LOOPS = 600;

/** The subtitle for this moment, or [] for none. */
export function noviceHint(c: HintContext): readonly string[] {
  const title = c.title.trim();
  const phrase = PHRASE_HINTS[title];
  if (phrase && phrase.length) return phrase;
  if (title) return [];
  if (c.warping) return PHRASE_HINTS[MSG.HYPERWARP_ENGAGED];
  if (c.view === 'CHART') {
    if (c.warps === 0) return ['MOVE THE DOT TO A ZYLON SECTOR', 'THEN F (FRONT VIEW) AND H TO HYPERWARP'];
    return [];
  }
  if (c.view === 'AFT') return c.aftLoops < VIEW_HINT_LOOPS ? ['LOOKING BACK: THE STICK WORKS REVERSED'] : [];
  if (c.view === 'LRS') return c.lrsLoops < VIEW_HINT_LOOPS ? ['YOUR SHIP IS IN THE MIDDLE', 'BLIPS ARE SHIPS IN THIS SECTOR'] : [];
  if (c.starbaseHere && c.dockings === 0) return ['STARBASE HERE: CENTRE IT, FLY CLOSE', 'THEN SPEED 0 TO DOCK (ENERGY, REPAIRS)'];
  if (c.warps === 0 && c.zylonsHere === 0) return ['G OPENS THE GALACTIC CHART', 'FIND ZYLONS AND HYPERWARP TO THEM'];
  return [];
}
