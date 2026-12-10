/**
 * Stage missions and the star rule.
 *
 * Every stage has exactly one concrete goal, and how few shots it took decides
 * ★1 · ★2 · ★3. There is deliberately no score gate: a player who finishes the
 * job finishes the stage, and the score only decides how many stars the clear
 * was worth.
 */

import type { ColorId } from './types';

export type MissionKind = 'target' | 'pop' | 'rescue' | 'clear';

export interface Mission {
  kind: MissionKind;
  /** Bubbles to pop / treasures to free (0 for "empty the board"). */
  goal: number;
  /** The colour to clear, for a `target` mission. */
  color?: ColorId;
  /** Shots a ★★★ run should need. */
  par: number;
}

/** ★3 for a tidy stage, ★2 when it took a while, ★1 for the clear itself. */
export function starsFor(shotsUsed: number, par: number): 1 | 2 | 3 {
  const shots = Math.max(1, Math.floor(shotsUsed));
  const line = Math.max(1, Math.floor(par));
  if (shots <= line) return 3;
  if (shots <= Math.round(line * 1.4) + 1) return 2;
  return 1;
}

/** Stars pay into the next stage's special gauge instead of the score. */
export function starCharge(stars: number): number {
  if (stars >= 3) return 60;
  if (stars === 2) return 35;
  return 15;
}
