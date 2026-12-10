/**
 * The two charged bubbles and the blast maths behind them.
 *
 * Kept apart from `game.ts` so the radius and the "which colour does the
 * rainbow take" rule can be tested on their own — they are the two places a
 * player would notice a wrong answer immediately.
 */

import { BUBBLE_DIAMETER, neighbors } from './hex';
import type { Cell, ColorId, Point } from './types';

export type SpecialKind = 'bomb' | 'rainbow';

/**
 * Blast radius of a bomb bubble.
 *
 * 157.5 world units clears the six touching bubbles and the ring just below
 * them (two rows down is 155.94 away) but stops short of the bubbles two
 * columns across (180), so a bomb feels like a punch, not a board wipe.
 */
export const BOMB_RADIUS = BUBBLE_DIAMETER * 1.75;

export interface BoardBubble {
  row: number;
  col: number;
  color: ColorId;
}

/** Every bubble whose centre sits inside the blast around `at`. */
export function inBlast(
  bubbles: readonly BoardBubble[],
  at: Point,
  centerOf: (row: number, col: number) => Point,
  radius: number = BOMB_RADIUS,
): BoardBubble[] {
  return bubbles.filter((b) => {
    const p = centerOf(b.row, b.col);
    return Math.hypot(p.x - at.x, p.y - at.y) <= radius;
  });
}

/**
 * The colour a rainbow bubble takes from the cell it lands in.
 *
 * The most common colour among the touching bubbles wins, so a rainbow thrown
 * into a pocket joins the biggest group there instead of a lone bubble.
 */
export function rainbowColorAt(
  grid: { at(row: number, col: number): ColorId | undefined },
  cell: Cell,
): ColorId | null {
  const counts = new Map<ColorId, number>();
  for (const [row, col] of neighbors(cell.row, cell.col)) {
    const color = grid.at(row, col);
    if (!color) continue;
    counts.set(color, (counts.get(color) ?? 0) + 1);
  }
  let best: ColorId | null = null;
  let bestCount = 0;
  for (const [color, count] of counts) {
    if (count > bestCount) {
      best = color;
      bestCount = count;
    }
  }
  return best;
}

/** Charged bubbles alternate: a bomb, then a rainbow, then a bomb again. */
export function nextSpecialKind(armed: number): SpecialKind {
  return armed % 2 === 0 ? 'bomb' : 'rainbow';
}
