import { describe, expect, it } from 'vitest';
import type { RankRecord } from '../core/rankHistory';
import { buildDebrief } from '../sim/debrief';
import { MissionScore, rateMission } from '../sim/rating';
import type { MissionOutcome } from '../rules/rating';
import { debriefTeletypeLines, PRESS_START, scoreLines } from './debriefTeletype';
import { lineText, TELETYPE_COLUMNS } from './teletype';

function mission(outcome: MissionOutcome, level: 'NOVICE' | 'PILOT' | 'WARRIOR' | 'COMMANDER' = 'PILOT') {
  const s = new MissionScore();
  for (let i = 0; i < 9; i++) s.zylonDestroyed();
  s.energyUsed(23);
  for (let i = 0; i < 4; i++) s.fleetMoveTick();
  s.starbaseDestroyedByZylons();
  s.starbaseShotByYou();
  const rating = rateMission(level, outcome, s.score);
  return buildDebrief({ rating, score: s, energyUnits: 2345, starDate: '02.50' });
}

const rec = (rank: RankRecord['rank'], classNumber: number, total: number, level: RankRecord['level'] = 'NOVICE'): RankRecord => ({
  at: '2026-11-28T00:00:00Z',
  level,
  outcome: 'complete',
  rank,
  classNumber,
  total,
});

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `-${-n}` : '0');

describe('bend 6 debrief teletype lines (§14, §17.10)', () => {
  it('prints every number of the rating breakdown exactly, right-aligned, and the total', () => {
    for (const outcome of ['complete', 'zeroEnergy', 'aborted', 'destroyed'] as const) {
      const d = mission(outcome);
      const lines = scoreLines(d).map(lineText);
      d.lines.forEach((l, i) => {
        expect(lines[i].endsWith(` ${signed(l.points)}`)).toBe(true);
        // What was counted is printed too (e.g. "9 X 6", "2345", "02.50").
        const counted = l.detail.match(/\d+(?:\.\d+)?/g) ?? [];
        for (const n of counted) if (i > 0) expect(lines[i]).toContain(n);
      });
      const total = lines[lines.length - 1];
      expect(total.startsWith('TOTAL SCORE')).toBe(true);
      expect(total.endsWith(` ${d.total}`)).toBe(true);
      expect(d.total).toBe(d.rating.total);
      // The printed points add up to the printed total.
      const sum = lines.slice(0, 6).reduce((t, l) => t + Number(l.trim().split(/\s+/).pop()), 0);
      expect(sum).toBe(d.total);
    }
  });

  it('the seed-1979 style card: same figures as the old card', () => {
    const s = new MissionScore();
    for (let i = 0; i < 3; i++) s.zylonDestroyed();
    s.energyUsed(9);
    s.fleetMoveTick();
    const rating = rateMission('NOVICE', 'destroyed', s.score);
    const d = buildDebrief({ rating, score: s, energyUnits: 943, starDate: '01.29' });
    expect(scoreLines(d).map(lineText)).toEqual([
      'MISSION BONUS    +40',
      'ZYLONS 3 X 6     +18',
      'ENERGY 943 UNITS  -9',
      'STAR DATE 01.29   -1',
      'BASES LOST 0 X 18  0',
      'BASES SHOT 0 X 3   0',
      '--------------------',
      'TOTAL SCORE       48',
    ]);
  });

  it('opens with the ROM end sequence (shown once), then the level, score, earlier missions and PRESS START', () => {
    const d = mission('complete');
    const r = d.rating;
    const all = debriefTeletypeLines(d, [rec(r.rank, r.classNumber, r.total, 'PILOT'), rec('ROOKIE', 5, 48), rec('ROOKIE', 1, 78, 'COMMANDER'), rec('ROOKIE', 2, 70)]).map(lineText);
    expect(all.slice(0, 3)).toEqual(['STAR FLEET TO', 'STAR CRUISER 7', 'MISSION COMPLETE']);
    expect(all).toContain('NEW RANK IS:');
    expect(all.filter((l) => l.includes(r.rank))).toHaveLength(1);
    expect(all).toContain(`${r.rank} CLASS ${r.classNumber}`.slice(0, TELETYPE_COLUMNS));
    expect(all).toContain('PILOT MISSION');
    const i = all.indexOf('EARLIER MISSIONS');
    expect(all.slice(i + 1, i + 3)).toEqual(['NOVI ROOKIE 5     48', 'COMM ROOKIE 1     78']);
    expect(all[all.length - 1]).toBe(PRESS_START);
    for (const l of all) expect(l.length).toBeLessThanOrEqual(TELETYPE_COLUMNS);
  });

  it('every outcome and the longest rank fit the 20 columns; no history on a first mission', () => {
    for (const outcome of ['complete', 'zeroEnergy', 'aborted', 'destroyed'] as const) {
      const d = mission(outcome, 'COMMANDER');
      const all = debriefTeletypeLines(d, [rec('GARBAGE SCOW CAPTAIN', 3, 40)]).map(lineText);
      expect(all).not.toContain('EARLIER MISSIONS');
      for (const l of all) expect(l.length).toBeLessThanOrEqual(TELETYPE_COLUMNS);
    }
    const d = mission('destroyed');
    const all = debriefTeletypeLines(d, []).map(lineText);
    expect(all.slice(0, 6)).toEqual(['STAR FLEET TO', 'ALL UNITS', 'STAR CRUISER 7', 'DESTROYED', 'BY ZYLON FIRE', 'POSTHUMOUS RANK IS:']);
  });
});
