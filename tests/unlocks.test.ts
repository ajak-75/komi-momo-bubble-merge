import { describe, expect, it } from 'vitest';
import { CHARS, type CharId } from '../src/core/config';
import { UNLOCKS, nextUnlock, unlockAt, unlockedChars } from '../src/core/unlocks';
import { TOTAL_STAGES } from '../src/core/stages';

describe('character unlocks (the keep-playing ladder)', () => {
  it('is a rising ladder of milestones that fits inside the 20-stage road', () => {
    let prev = 0;
    for (const u of UNLOCKS) {
      expect(u.stage).toBeGreaterThan(prev);
      expect(u.stage).toBeLessThanOrEqual(TOTAL_STAGES);
      prev = u.stage;
    }
    expect(UNLOCKS[0].stage).toBe(1);
    expect(UNLOCKS[UNLOCKS.length - 1].stage).toBe(TOTAL_STAGES);
  });

  it('hands out a real character sprite, once each, named in both languages', () => {
    const seen = new Set<CharId>();
    for (const u of UNLOCKS) {
      expect(u.char in CHARS).toBe(true);
      expect(seen.has(u.char)).toBe(false);
      seen.add(u.char);
      expect(u.name.ko.length).toBeGreaterThan(0);
      expect(u.name.en.length).toBeGreaterThan(0);
    }
  });

  it('tells the clear panel what was just won and what is next', () => {
    expect(unlockAt(1)?.char).toBe('momoHoodie');
    expect(unlockAt(3)?.char).toBe('kingKomi');
    expect(unlockAt(4)).toBeUndefined();
    expect(unlockAt(10)?.char).toBe('royal');
    expect(unlockedChars(0)).toEqual([]);
    expect(unlockedChars(3)).toEqual(['momoHoodie', 'komiRibbon', 'kingKomi']);
    expect(nextUnlock(0)?.stage).toBe(1);
    expect(nextUnlock(3)?.stage).toBe(5);
    expect(nextUnlock(19)?.stage).toBe(20);
    expect(nextUnlock(20)).toBeUndefined();
  });
});
