import { describe, expect, it } from 'vitest';
import { starCharge, starsFor } from '../src/core/missions';

describe('stars', () => {
  it('gives ★★★ on the par line, ★★ a little over, ★ for finishing', () => {
    expect(starsFor(1, 5)).toBe(3);
    expect(starsFor(5, 5)).toBe(3);
    expect(starsFor(6, 5)).toBe(2);
    expect(starsFor(8, 5)).toBe(2);
    expect(starsFor(9, 5)).toBe(1);
    expect(starsFor(30, 5)).toBe(1);
  });

  it('never punishes a par of zero', () => {
    expect(starsFor(1, 0)).toBe(3);
    expect(starsFor(2, 0)).toBe(2);
  });

  it('pays stars into the next stage gauge', () => {
    expect(starCharge(3)).toBe(60);
    expect(starCharge(2)).toBe(35);
    expect(starCharge(1)).toBe(15);
    expect(starCharge(0)).toBe(15);
  });
});
