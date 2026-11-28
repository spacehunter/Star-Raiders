/**
 * Part 4 bend 6: what the debrief teletype prints (MANUAL_SPEC §14, §17.10). The numbers are the
 * Debrief's (sim/debrief.ts), unchanged; only the presentation is new.
 *
 * It opens with the ROM's own end sequence (§17.10: `STAR FLEET TO / STAR CRUISER 7 / MISSION
 * COMPLETE / NEW RANK IS: / <rank> / CLASS n / ...`), which used to play on the title line before
 * the card. Printed here instead, it shows once, then the mission level, the score breakdown, the
 * total, the last missions and PRESS START.
 */
import type { RankRecord } from '../core/rankHistory';
import { ROM_RGB } from '../render/palette';
import type { Debrief } from '../sim/debrief';
import { TELETYPE_COLUMNS, type TeletypeLine, type TeletypeSpan } from './teletype';

/** Earlier missions printed after the score. */
export const HISTORY_PRINTED = 2;

export const PRESS_START = 'PRESS START';

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `-${-n}` : '0');

/** A label (and detail) on the left, the points right-aligned in the 20 columns. */
function scoreLine(left: string[], points: number, leftColor: string = ROM_RGB.$AF): TeletypeLine {
  const right = signed(points);
  const room = TELETYPE_COLUMNS - right.length - 1;
  // The widest wording that still leaves a space before the points.
  const text = left.find((l) => l.length <= room) ?? left[left.length - 1].slice(0, room);
  return [
    [text.padEnd(TELETYPE_COLUMNS - right.length), leftColor],
    [right, points < 0 ? ROM_RGB.$5A : ROM_RGB.$B8],
  ];
}

const one = (text: string, color: string): TeletypeLine => [[text, color] as TeletypeSpan];

/**
 * The §17.10 end-sequence segments as teletype lines: one segment per line, except that
 * `POSTHUMOUS` + `RANK IS:` and `<rank>` + `CLASS n` share a line when they fit.
 */
export function endSequenceLines(d: Debrief): TeletypeLine[] {
  const r = d.rating;
  const result = new Set(['MISSION COMPLETE', 'MISSION ABORTED', 'DESTROYED', 'ZERO ENERGY', 'BY ZYLON FIRE']);
  const msgs = r.messages;
  const out: TeletypeLine[] = [];
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    const next = msgs[i + 1];
    const joinable = (m === r.rank && next === `CLASS ${r.classNumber}`) || (m === 'POSTHUMOUS' && next === 'RANK IS:');
    if (joinable && m.length + 1 + next.length <= TELETYPE_COLUMNS) {
      out.push(one(`${m} ${next}`, m === r.rank ? ROM_RGB.$FC : ROM_RGB.$AF));
      i++;
      continue;
    }
    const color =
      m === r.rank || m === `CLASS ${r.classNumber}`
        ? ROM_RGB.$FC
        : result.has(m)
          ? r.outcome === 'complete'
            ? ROM_RGB.$B8
            : ROM_RGB.$5A
          : ROM_RGB.$AF;
    out.push(one(m, color));
  }
  return out;
}

/** The score breakdown: one line per Debrief line, a rule and the total. */
export function scoreLines(d: Debrief): TeletypeLine[] {
  const [bonus, zylons, energy, time, lost, shot] = d.lines;
  const units = String(d.energyUnits);
  return [
    scoreLine(['MISSION BONUS', 'BONUS'], bonus.points),
    scoreLine([`ZYLONS ${zylons.detail}`, `ZYLONS ${d.kills}X6`], zylons.points),
    scoreLine([`ENERGY ${energy.detail}`, `ENERGY ${units} U`, `ENERGY ${units}`], energy.points),
    scoreLine([`STAR DATE ${time.detail}`, `TIME ${time.detail}`], time.points),
    scoreLine([`BASES LOST ${lost.detail}`, `BASES LOST ${d.starbasesLost}X18`, `LOST ${d.starbasesLost}X18`], lost.points),
    scoreLine([`BASES SHOT ${shot.detail}`, `BASES SHOT ${d.starbasesShot}X3`, `SHOT ${d.starbasesShot}X3`], shot.points),
    one('-'.repeat(TELETYPE_COLUMNS), ROM_RGB.$A6),
    [
      ['TOTAL SCORE'.padEnd(TELETYPE_COLUMNS - String(d.total).length), ROM_RGB.$FC],
      [String(d.total), ROM_RGB.$FC],
    ],
  ];
}

/** Earlier missions (the newest record is this one, already printed above). */
export function historyLines(history: readonly RankRecord[]): TeletypeLine[] {
  const earlier = history.slice(1, 1 + HISTORY_PRINTED);
  if (!earlier.length) return [];
  return [
    one('EARLIER MISSIONS', ROM_RGB.$5A),
    ...earlier.map((h): TeletypeLine => {
      const total = String(h.total);
      const room = TELETYPE_COLUMNS - total.length - 1;
      const words = [`${h.level.slice(0, 4)} ${h.rank} ${h.classNumber}`, `${h.rank} ${h.classNumber}`];
      const left = words.find((w) => w.length <= room) ?? words[1].slice(0, room);
      return [
        [left.padEnd(TELETYPE_COLUMNS - total.length), ROM_RGB.$AA],
        [total, ROM_RGB.$B8],
      ];
    }),
  ];
}

/** Everything the debrief prints, in order. */
export function debriefTeletypeLines(d: Debrief, history: readonly RankRecord[]): TeletypeLine[] {
  return [
    ...endSequenceLines(d),
    one(`${d.rating.level} MISSION`, ROM_RGB.$AF),
    ...scoreLines(d),
    ...historyLines(history),
    one(PRESS_START, ROM_RGB.$AF),
  ];
}
