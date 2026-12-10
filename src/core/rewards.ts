/**
 * What a stage clear actually hands back.
 *
 * A clear used to be a star and a line of text. Now it pays three things the
 * player keeps between rounds — gold coins, charged bubbles and a stamp — so a
 * clear is worth something on the next board and the menu shows the pile
 * growing. The numbers live here (not in the panel) so a test can pin them.
 */

import { STAMP_GOAL } from './config';

export interface Reward {
  coins: number;
  /** Charged bubbles handed out, spent from the launcher's item buttons. */
  bomb: number;
  rainbow: number;
  /** Collection stamps; every `STAMP_GOAL` of them pays a spare rainbow. */
  stamps: number;
}

/**
 * The clear reward for a stage.
 *
 * Coins stay inside 100–300 as the road climbs (★★★ always pays the most), one
 * bomb bubble is always handed over, and a perfect ★★★ or every fifth stamp
 * adds a rainbow bubble on top.
 */
export function clearReward(stars: number, level: number, stampsBefore: number): Reward {
  const s = Math.max(1, Math.min(3, Math.floor(stars) || 1));
  const stage = Math.max(1, Math.floor(level) || 1);
  const coins = Math.min(300, 100 + 50 * s + 10 * Math.min(5, Math.floor(stage / 4)));
  const stamp = Math.max(0, Math.floor(stampsBefore) || 0);
  const before = Math.floor(stamp / STAMP_GOAL);
  const after = Math.floor((stamp + 1) / STAMP_GOAL);
  const rainbow = (s >= 3 ? 1 : 0) + (after > before ? 1 : 0);
  return { coins, bomb: 1, rainbow, stamps: 1 };
}

/** Coins left after buying one bubble, or null when the purse is too thin. */
export function payFor(coins: number, price: number): number | null {
  const purse = Math.max(0, Math.floor(coins) || 0);
  const cost = Math.max(0, Math.floor(price) || 0);
  if (purse < cost) return null;
  return purse - cost;
}
