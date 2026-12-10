import { describe, expect, it } from 'vitest';
import { fitView } from '../src/core/view';
import { MIN_VIEW_HEIGHT } from '../src/core/config';
import { BOARD_WIDTH } from '../src/core/hex';

describe('fitting the world onto a field', () => {
  it('lets the width decide on a phone held upright', () => {
    const fit = fitView(390, 756, 3);
    expect(fit.scale).toBeCloseTo((390 * 3) / BOARD_WIDTH, 6);
    expect(fit.offsetX).toBe(0);
    expect(fit.worldH).toBeGreaterThan(MIN_VIEW_HEIGHT);
  });

  it('keeps the world tall enough on a short window, with even side margins', () => {
    const fit = fitView(520, 572, 2);
    expect(fit.worldH).toBeCloseTo(MIN_VIEW_HEIGHT, 6);
    expect(fit.offsetX).toBeGreaterThan(0);
    // The board is centred: both margins are the same and nothing is clipped.
    expect(BOARD_WIDTH * fit.scale + fit.offsetX * 2).toBeCloseTo(520 * 2, 6);
  });

  it('never shows a world shorter than the deepest board needs', () => {
    const fields: Array<[number, number, number]> = [
      [320, 400, 1],
      [520, 700, 2],
      [1920, 660, 1],
      [390, 844, 3],
      [1024, 768, 1],
    ];
    for (const [w, h, dpr] of fields) {
      const fit = fitView(w, h, dpr);
      expect(fit.worldH, `${w}x${h}@${dpr}`).toBeGreaterThanOrEqual(MIN_VIEW_HEIGHT - 1e-6);
      expect(fit.offsetX).toBeGreaterThanOrEqual(0);
    }
  });
});
