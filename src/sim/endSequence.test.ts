import { describe, expect, it } from 'vitest';
import {
  DESTROYED_FLASH_LOOPS,
  END_LEAD_LOOPS,
  EndSequence,
  endingLoopRate,
  endingStyle,
  ROM_FRAMES_PER_LOOP_EXPLOSION,
  ROM_FRAMES_PER_LOOP_FLASH,
} from './endSequence';
import { EXPLOSION_FRAGMENTS, EXPLOSION_LIFE, visibleFragments, ZylonSim } from './zylons';
import type { MissionOutcome } from '../rules/rating';

const OUTCOMES: MissionOutcome[] = ['destroyed', 'zeroEnergy', 'complete', 'aborted'];

/** Loops until the debrief may start. */
function loopsToDebrief(outcome: MissionOutcome): number {
  const e = new EndSequence(outcome);
  let n = 0;
  while (!e.loop() && n < 10000) n++;
  return n + 1;
}

describe('§17.7 / §17.10 end sequences play before the debrief (R: GAMEOVER)', () => {
  it('every ending shows its blank lead for 61 loops before the debrief starts', () => {
    for (const o of OUTCOMES) {
      const e = new EndSequence(o);
      expect(e.done).toBe(false);
      expect(loopsToDebrief(o)).toBe(END_LEAD_LOOPS);
    }
  });

  it('ship destroyed: panel hidden, engines off, 17 loops of random background, not skippable', () => {
    expect(endingStyle('destroyed')).toEqual({ panel: false, stopEngines: true, flashLoops: DESTROYED_FLASH_LOOPS, skippable: false });
    expect(DESTROYED_FLASH_LOOPS).toBe(17);
    // The flash ends well before the debrief, inside the explosion.
    expect(DESTROYED_FLASH_LOOPS).toBeLessThan(END_LEAD_LOOPS);
    expect(new EndSequence('destroyed').canSkip).toBe(false);
  });

  it('zero energy (and the bend-7 abort): the engines shut down, the panel stays, no flash', () => {
    for (const o of ['zeroEnergy', 'aborted'] as const) {
      expect(endingStyle(o)).toEqual({ panel: true, stopEngines: true, flashLoops: 0, skippable: true });
    }
  });

  it('mission complete (GAMEOVER2): the ship keeps its speed and the panel, no flash', () => {
    expect(endingStyle('complete')).toEqual({ panel: true, stopEngines: false, flashLoops: 0, skippable: true });
  });

  it('the loops slow to the cartridge pace while an explosion is drawn', () => {
    expect(endingLoopRate(0)).toBe(1);
    expect(endingLoopRate(EXPLOSION_LIFE - 1)).toBeCloseTo(1 / ROM_FRAMES_PER_LOOP_FLASH);
    expect(endingLoopRate(60)).toBeCloseTo(1 / ROM_FRAMES_PER_LOOP_EXPLOSION);
    // atari800 reference: the hit at frame 441, the 128-loop explosion over by frame ~666.
    let frames = 0;
    for (let life = EXPLOSION_LIFE - 1; life > 0; life--) frames += 1 / endingLoopRate(life);
    expect(frames).toBeGreaterThan(205);
    expect(frames).toBeLessThan(240);
  });
});

describe('the explosion plays out under the end sequence', () => {
  it('a torpedo hit with the shields down leaves a 32-fragment explosion on us that outlives the lead', () => {
    let n = 7;
    const sim = new ZylonSim(() => (n = (n * 73 + 41) & 0xff) / 256);
    Object.assign(sim.pl2, { kind: 'torpedo', life: 62, x: 0, y: 0, z: 400, vel: { x: 0, y: 0, z: -80 } });
    let hit = false;
    for (let i = 0; i < 20 && !hit; i++) {
      const ev = sim.loop({
        turn: { x: 0, y: 0 },
        velocity: 0,
        view: 'FRONT',
        level: 'NOVICE',
        sectorZylons: 0,
        starbaseSector: false,
        hyperwarp: false,
        count256: i,
        computer: false,
      });
      hit = ev.some((e) => e.type === 'shipHit');
    }
    expect(hit).toBe(true);
    const e = sim.explosion!;
    expect(e.fragments).toHaveLength(EXPLOSION_FRAGMENTS);
    for (const f of e.fragments) expect(Math.abs(f.z)).toBeLessThan(256);

    // The end sequence: only the explosion moves, loop by loop, through the lead and beyond.
    const end = new EndSequence('destroyed');
    while (!end.loop()) sim.explosionLoop({ x: 0, y: 0 }, 0);
    expect(sim.explosion).not.toBeNull();
    expect(sim.explosion!.life).toBeGreaterThan(EXPLOSION_LIFE - END_LEAD_LOOPS - 2);
    while (sim.explosion) sim.explosionLoop({ x: 0, y: 0 }, 0);
  });

  it('fragments thin out over the last 23 loops (R: MAXSPCOBJIND)', () => {
    const fragments = Array.from({ length: 32 }, () => ({ x: 0, y: 0, z: 0, vel: { x: 0, y: 0, z: 0 } }));
    expect(visibleFragments(null)).toHaveLength(0);
    expect(visibleFragments({ life: 100, fragments })).toHaveLength(32);
    expect(visibleFragments({ life: 23, fragments })).toHaveLength(32);
    expect(visibleFragments({ life: 22, fragments })).toHaveLength(31);
    expect(visibleFragments({ life: 1, fragments })).toHaveLength(10);
  });
});
