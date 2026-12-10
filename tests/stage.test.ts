import { describe, expect, it } from 'vitest';
import { BubbleShooter } from '../src/core/game';
import type { GameEvent } from '../src/core/game';
import { CLEAR_BONUS, POP_BASE, SHOT_BONUS } from '../src/core/config';
import { createRng } from '../src/core/rng';
import { defaultSave, recordStars, starsOf, totalStars } from '../src/core/storage';
import { TOTAL_STAGES, stageSpec } from '../src/core/stages';

function newGame(seed = 7): BubbleShooter {
  const game = new BubbleShooter(createRng(seed));
  game.takeEvents();
  return game;
}

function fly(game: BubbleShooter, seconds = 2): void {
  const step = 1 / 60;
  for (let t = 0; t < seconds; t += step) {
    game.update(step);
    if (!game.flying && game.phase !== 'flying') return;
  }
}

function find(events: GameEvent[], type: GameEvent['type']): GameEvent | undefined {
  return events.find((e) => e.type === type);
}

/** Three reds with a gap the cannon can shoot through, as in the base tests. */
const THREE_REDS = [
  { row: 0, col: 0, color: 'mint' as const },
  { row: 2, col: 3, color: 'red' as const },
  { row: 2, col: 4, color: 'red' as const },
];

describe('stages', () => {
  it('deals the stage table board, mission and par', () => {
    const game = newGame();
    game.startLevel(1);
    const spec = stageSpec(1);
    expect(game.count).toBe(game.bubbles().length);
    expect(game.mission).toMatchObject({ kind: spec.mission, par: spec.par });
    if (spec.mission === 'target') expect(game.mission?.color).toBe(spec.target);
    expect(game.waveTotal).toBe(spec.waves);
    expect(game.wavesLeft).toBe(spec.waves);
    expect(game.cfg.dropEvery).toBe(spec.dropEvery);
    expect(game.cfg.colors).toEqual(spec.colors);
  });

  it('clears a target stage when that colour is gone', () => {
    const game = newGame();
    game.loadBoard(THREE_REDS, {
      current: 'red',
      mission: { kind: 'target', color: 'red', goal: 3, par: 3 },
    });
    game.fire();
    fly(game);
    expect(game.phase).toBe('cleared');
    expect(game.targetPopped).toBe(3);
    expect(game.stars).toBe(3);
    const clear = find(game.takeEvents(), 'clear');
    expect(clear).toMatchObject({ type: 'clear', level: 1, stars: 3, final: false });
  });

  it('clears a pop stage when enough bubbles have gone', () => {
    const game = newGame();
    game.loadBoard(THREE_REDS, {
      current: 'red',
      mission: { kind: 'pop', goal: 3, par: 3 },
    });
    game.fire();
    fly(game);
    expect(game.phase).toBe('cleared');
    expect(game.popped).toBe(3);
    expect(game.missionProgress()).toMatchObject({ have: 3, goal: 3, done: true });
  });

  it('frees every treasure a rescue stage asks for', () => {
    const game = newGame();
    game.loadBoard(
      [
        { row: 2, col: 3, color: 'red' },
        { row: 2, col: 4, color: 'red' },
        { row: 2, col: 5, color: 'red', treasure: true },
      ],
      { current: 'red', mission: { kind: 'rescue', goal: 1, par: 3 } },
    );
    expect(game.bubbles().filter((b) => b.treasure)).toHaveLength(1);
    game.fire();
    fly(game);
    expect(game.rescued).toBe(1);
    expect(game.phase).toBe('cleared');
  });

  it('lets an empty-the-board stage finish with a bubble or two left', () => {
    const game = newGame();
    game.loadBoard(
      [
        { row: 0, col: 0, color: 'mint' },
        { row: 2, col: 3, color: 'red' },
        { row: 2, col: 4, color: 'red' },
        { row: 6, col: 0, color: 'sky' },
        { row: 6, col: 1, color: 'sky' },
      ],
      { current: 'red', mission: { kind: 'clear', goal: 3, par: 4 } },
    );
    game.fire();
    fly(game);
    // The two sky bubbles at the bottom were dropped, so five bubbles are gone.
    expect(game.phase).toBe('cleared');
    expect(game.count).toBeLessThanOrEqual(2);
  });

  it('opens every stage with the mission the table promises', () => {
    const game = newGame();
    for (let n = 1; n <= TOTAL_STAGES; n++) {
      const spec = stageSpec(n);
      game.startLevel(n);
      expect(game.level).toBe(n);
      expect(game.mission?.kind).toBe(spec.mission);
      expect(game.mission?.par).toBe(spec.par);
      if (spec.mission === 'target') {
        expect(game.mission?.goal).toBeGreaterThan(0);
        expect(game.mission?.color).toBe(spec.target);
      }
      if (spec.mission === 'rescue') {
        // The opening board carries some of the treasures and the ceiling feeds
        // the rest, so the two together have to cover the goal.
        expect(game.bubbles().filter((b) => b.treasure).length).toBeGreaterThanOrEqual(2);
        expect(game.mission?.goal).toBe(spec.goal);
      }
      expect(game.phase).toBe('ready');
      expect(game.count).toBeGreaterThan(0);
    }
  });

  it('stops at stage twenty and marks it final', () => {
    const game = newGame();
    game.startLevel(19);
    expect(game.isFinal).toBe(false);
    game.nextLevel();
    expect(game.level).toBe(TOTAL_STAGES);
    expect(game.isFinal).toBe(true);
    game.nextLevel();
    expect(game.level).toBe(TOTAL_STAGES);
    game.startLevel(99);
    expect(game.level).toBe(TOTAL_STAGES);
  });

  it('pays a bigger clear bonus on a later stage', () => {
    const game = newGame();
    game.startLevel(4);
    const spec = stageSpec(4);
    game.loadBoard(
      [
        { row: 2, col: 3, color: 'red' },
        { row: 2, col: 4, color: 'red' },
      ],
      { current: 'red', mission: { kind: 'target', color: 'red', goal: 3, par: spec.par } },
    );
    game.fire();
    fly(game);
    // par 86 against one shot: the shot bonus is the unused shots.
    expect(game.shotBonus).toBe((spec.par - 1) * SHOT_BONUS);
    expect(game.score).toBe(POP_BASE * 3 + CLEAR_BONUS * 4 + game.shotBonus);
  });
});

describe('floor bounces', () => {
  it('pays a bonus every time a dropped bubble bounces', () => {
    const game = newGame();
    game.loadBoard([
      { row: 2, col: 3, color: 'red' },
      { row: 2, col: 4, color: 'red' },
      { row: 6, col: 0, color: 'sky' },
      { row: 6, col: 1, color: 'sky' },
    ], { current: 'red' });
    const before = game.score;
    game.fire();
    fly(game, 3);
    for (let i = 0; i < 240; i++) game.update(1 / 60);
    const bounce = game.takeEvents().find((e) => e.type === 'bounce');
    expect(bounce).toBeTruthy();
    if (bounce?.type !== 'bounce') throw new Error('unreachable');
    expect(bounce.points).toBeGreaterThan(0);
    expect(game.score).toBeGreaterThan(before);
  });

  it('bounces twice and then settles on the floor', () => {
    const game = newGame();
    game.loadBoard([
      { row: 2, col: 3, color: 'red' },
      { row: 2, col: 4, color: 'red' },
      { row: 6, col: 0, color: 'sky' },
      { row: 6, col: 1, color: 'sky' },
    ], { current: 'red' });
    game.fire();
    fly(game, 3);
    for (let i = 0; i < 300; i++) game.update(1 / 60);
    for (const bubble of game.falling) {
      expect(bubble.bounces).toBeLessThanOrEqual(2);
      expect(bubble.y + 45).toBeLessThanOrEqual(game.floorY + 1);
    }
  });
});

describe('charged bubbles', () => {
  it('fills the gauge with a pop and arms the loaded bubble', () => {
    const game = newGame();
    game.loadBoard(THREE_REDS, { current: 'red', charge: 95 });
    game.fire();
    fly(game);
    expect(game.currentSpecial).toBe('bomb');
    expect(game.charge).toBe(0);
    expect(find(game.takeEvents(), 'special')).toMatchObject({ type: 'special', kind: 'bomb' });
  });

  it('blows up the bubbles around the impact point', () => {
    const game = newGame();
    game.loadBoard(
      [
        { row: 1, col: 2, color: 'sky' },
        { row: 1, col: 3, color: 'red' },
        { row: 1, col: 4, color: 'mint' },
      ],
      { current: 'violet' },
    );
    game.currentSpecial = 'bomb';
    game.setAngle(0);
    game.fire();
    fly(game);
    const bomb = find(game.takeEvents(), 'bomb');
    expect(bomb).toBeTruthy();
    if (bomb?.type !== 'bomb') throw new Error('unreachable');
    expect(bomb.cells).toHaveLength(3);
    expect(bomb.points).toBe(POP_BASE * 3);
    expect(game.bubbleAt(1, 3)).toBeUndefined();
  });

  it('lets the rainbow clear the colour it lands next to', () => {
    const game = newGame();
    game.loadBoard(
      [
        { row: 0, col: 3, color: 'sky' },
        { row: 0, col: 4, color: 'sky' },
      ],
      { current: 'sky' },
    );
    game.currentSpecial = 'rainbow';
    game.setAngle(0);
    game.fire();
    fly(game);
    const rainbow = find(game.takeEvents(), 'rainbow');
    expect(rainbow).toMatchObject({ type: 'rainbow', color: 'sky' });
    if (rainbow?.type !== 'rainbow') throw new Error('unreachable');
    expect(rainbow.cells).toHaveLength(2);
    expect(game.bubbleAt(0, 3)).toBeUndefined();
  });

  it('carries a charged bubble across a swap', () => {
    const game = newGame();
    game.loadBoard([{ row: 0, col: 0, color: 'mint' }], { current: 'red', next: 'sky' });
    game.currentSpecial = 'rainbow';
    game.swap();
    expect(game.current).toBe('sky');
    expect(game.currentSpecial).toBeNull();
    expect(game.nextSpecial).toBe('rainbow');
  });

  it('starts the next stage with the gauge the stars paid for', () => {
    const game = newGame();
    game.nextLevel(60);
    expect(game.level).toBe(2);
    expect(game.charge).toBe(60);
    expect(game.chargeRatio).toBeCloseTo(0.6, 6);
  });
});

describe('star progress', () => {
  it('keeps the best stars per stage and adds them up', () => {
    let save = recordStars(defaultSave(), 3, 2);
    expect(starsOf(save, 3)).toBe(2);
    save = recordStars(save, 3, 1);
    expect(starsOf(save, 3)).toBe(2);
    save = recordStars(save, 3, 3);
    save = recordStars(save, 4, 1);
    expect(starsOf(save, 3)).toBe(3);
    expect(totalStars(save)).toBe(4);
    expect(starsOf(save, 9)).toBe(0);
  });
});
