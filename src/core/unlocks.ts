/**
 * Character unlocks — the "keep playing" ladder.
 *
 * Every milestone stage hands out one of the KOMI & MOMO character portraits
 * cut from the 2026-12-19 close-up sheets. The stage-clear panel shows the one
 * just won ("NEW CHARACTER!") and teases the next, so the NEXT STAGE button is
 * always pointing at something the player wants to see.
 *
 * Pure data + helpers, no DOM: tested in tests/unlocks.test.ts.
 */

import type { CharId } from './config';

export interface Unlock {
  /** Stage whose clear unlocks this character (1-based). */
  stage: number;
  char: CharId;
  name: { ko: string; en: string };
}

export const UNLOCKS: Unlock[] = [
  { stage: 1, char: 'momoHoodie', name: { ko: '기본 모모', en: 'Basic Momo' } },
  { stage: 2, char: 'komiRibbon', name: { ko: '리본 코미', en: 'Ribbon Komi' } },
  { stage: 3, char: 'kingKomi', name: { ko: '왕관 대왕 코미', en: 'Crown King Komi' } },
  { stage: 5, char: 'momoGolfer', name: { ko: '골프 모모', en: 'Golfer Momo' } },
  { stage: 7, char: 'momoBeret', name: { ko: '베레모 모모', en: 'Beret Momo' } },
  { stage: 10, char: 'royal', name: { ko: '왕실 커플 코미·모모', en: 'Royal Couple' } },
  { stage: 12, char: 'komiIdol', name: { ko: '아이돌 코미', en: 'Idol Komi' } },
  { stage: 15, char: 'komiFlower', name: { ko: '꽃왕관 코미', en: 'Flower-Crown Komi' } },
  { stage: 18, char: 'kingMomo', name: { ko: '왕관 임금 모모', en: 'King Momo' } },
  { stage: 20, char: 'komiPrincess', name: { ko: '핑크 공주 코미', en: 'Princess Komi' } },
];

/** The unlock handed out for clearing `stage`, if any. */
export function unlockAt(stage: number): Unlock | undefined {
  return UNLOCKS.find((u) => u.stage === stage);
}

/** Character ids unlocked once `clearedStage` stages have been cleared. */
export function unlockedChars(clearedStage: number): CharId[] {
  return UNLOCKS.filter((u) => u.stage <= clearedStage).map((u) => u.char);
}

/** The next character still waiting ahead of `clearedStage` (undefined when all are in). */
export function nextUnlock(clearedStage: number): Unlock | undefined {
  return UNLOCKS.find((u) => u.stage > clearedStage);
}
