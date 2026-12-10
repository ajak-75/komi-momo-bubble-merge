import { describe, expect, it } from 'vitest';
import { clearReward, payFor } from '../src/core/rewards';
import { STAMP_GOAL } from '../src/core/config';
import { BubbleShooter } from '../src/core/game';
import { createRng } from '../src/core/rng';

function newGame(seed = 3): BubbleShooter {
  const game = new BubbleShooter(createRng(seed));
  game.takeEvents();
  return game;
}

describe('clear rewards', () => {
  it('pays 100–300 coins, a bomb and a stamp for any clear', () => {
    for (let stage = 1; stage <= 20; stage++) {
      for (let stars = 1; stars <= 3; stars++) {
        const reward = clearReward(stars, stage, 0);
        expect(reward.coins).toBeGreaterThanOrEqual(100);
        expect(reward.coins).toBeLessThanOrEqual(300);
        expect(reward.bomb).toBe(1);
        expect(reward.stamps).toBe(1);
      }
    }
  });

  it('pays more for a better clear and for a later stage', () => {
    expect(clearReward(3, 1, 0).coins).toBeGreaterThan(clearReward(1, 1, 0).coins);
    expect(clearReward(2, 16, 0).coins).toBeGreaterThan(clearReward(2, 4, 0).coins);
  });

  it('hands out a rainbow for a perfect clear and on every fifth stamp', () => {
    expect(clearReward(1, 3, 0).rainbow).toBe(0);
    expect(clearReward(2, 3, 0).rainbow).toBe(0);
    expect(clearReward(3, 3, 0).rainbow).toBe(1);
    // The fifth stamp of a run pays a spare rainbow on top of the clear.
    expect(clearReward(1, 3, STAMP_GOAL - 1).rainbow).toBe(1);
    expect(clearReward(1, 3, STAMP_GOAL - 2).rainbow).toBe(0);
  });

  it('refuses a purchase the purse cannot cover', () => {
    expect(payFor(500, 300)).toBe(200);
    expect(payFor(299, 300)).toBeNull();
    expect(payFor(300, 300)).toBe(0);
  });
});

describe('charged bubbles from the bag', () => {
  const BOARD = [
    { row: 1, col: 2, color: 'sky' as const },
    { row: 1, col: 3, color: 'red' as const },
    { row: 1, col: 4, color: 'mint' as const },
  ];

  it('loads a bomb on the muzzle and fires it as a bomb', () => {
    const game = newGame();
    game.loadBoard(BOARD, { current: 'violet' });
    expect(game.loadItem('bomb')).toBe(true);
    expect(game.currentSpecial).toBe('bomb');
    expect(game.takeEvents().find((e) => e.type === 'item')).toMatchObject({ kind: 'bomb' });
    game.setAngle(0);
    game.fire();
    for (let i = 0; i < 900; i++) {
      if ((game.phase as string) !== 'flying') break;
      game.update(1 / 120);
    }
    const events = game.takeEvents();
    expect(events.find((e) => e.type === 'bomb')).toBeTruthy();
    expect(game.currentSpecial).toBeNull();
  });

  it('refuses a second bubble while one is already charged or a shot is flying', () => {
    const game = newGame();
    game.loadBoard(BOARD, { current: 'violet' });
    expect(game.loadItem('bomb')).toBe(true);
    expect(game.loadItem('rainbow')).toBe(false);
    game.fire();
    expect(game.loadItem('rainbow')).toBe(false);
  });
});
