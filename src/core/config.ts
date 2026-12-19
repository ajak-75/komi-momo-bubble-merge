/** Colours, level curve and board constants for the bubble shooter. */

import type { ColorDef, ColorId } from './types';

/**
 * Six bubbles cut from the official KOMI & MOMO glass-bubble art.
 *
 * The six were picked for a bubble shooter's first rule — one glance, one
 * colour — so every bubble has its own hue: violet, red, mint, pink, sky, gold.
 */
export const COLORS: Record<ColorId, ColorDef> = {
  violet: {
    id: 'violet',
    sprite: './assets/bubbles/violet.webp',
    tint: '#6A2BF5',
    glow: '#B492FF',
    name: { en: 'Paw', ko: '발바닥' },
  },
  red: {
    id: 'red',
    sprite: './assets/bubbles/red.webp',
    tint: '#DF1F33',
    glow: '#FF8F7E',
    name: { en: 'Flower', ko: '단청 꽃' },
  },
  mint: {
    id: 'mint',
    sprite: './assets/bubbles/mint.webp',
    tint: '#37D2A4',
    glow: '#9BF0D4',
    name: { en: 'Beret', ko: '베레모' },
  },
  pink: {
    id: 'pink',
    sprite: './assets/bubbles/pink.webp',
    tint: '#F0398F',
    glow: '#FFA5CF',
    name: { en: 'Ribbon', ko: '리본' },
  },
  sky: {
    id: 'sky',
    sprite: './assets/bubbles/sky.webp',
    tint: '#2FB8E8',
    glow: '#A9E6FF',
    name: { en: 'Hanbok', ko: '한복' },
  },
  gold: {
    id: 'gold',
    sprite: './assets/bubbles/gold.webp',
    tint: '#F0AE1E',
    glow: '#FFE59A',
    name: { en: 'Crown', ko: '황금 대왕' },
  },
};

export const COLOR_ORDER: ColorId[] = ['violet', 'red', 'mint', 'pink', 'sky', 'gold'];

/** Player-facing palette order in the tiny legend (kept short for mobile). */
export const ALL_COLORS = COLOR_ORDER;

export interface LevelConfig {
  level: number;
  rows: number;
  colors: ColorId[];
  /** Shots allowed before the ceiling pushes a new row down. */
  dropEvery: number;
}

/** Endless curve: a row more every second level, a colour more every third. */
export function levelConfig(level: number): LevelConfig {
  const n = Math.max(1, Math.floor(level));
  const rows = Math.min(12, 3 + Math.floor((n - 1) / 2));
  const colorCount = Math.min(COLOR_ORDER.length, 4 + Math.floor((n - 1) / 3));
  const dropEvery = Math.max(5, 9 - Math.floor((n - 1) / 2));
  return { level: n, rows, colors: COLOR_ORDER.slice(0, colorCount), dropEvery };
}

/* --------------------------------------------------------------- scoring */

export const POP_BASE = 10;
export const POP_EXTRA = 15;
export const DROP_POINTS = 25;
/** Paid per bounce when a knocked-off bubble hits the floor. */
export const BOUNCE_POINTS = 15;
export const CLEAR_BONUS = 300;
/** Paid for every shot left under `par` when the stage is cleared. */
export const SHOT_BONUS = 25;
export const MAX_MULTIPLIER = 4;

export function comboMultiplier(combo: number): number {
  if (combo <= 1) return 1;
  return Math.min(MAX_MULTIPLIER, 1 + (combo - 1) * 0.5);
}

/* -------------------------------------------------------------- specials */

/** The gauge fills to this and the loaded bubble turns special. */
export const CHARGE_MAX = 100;
export const CHARGE_PER_POP = 9;
export const CHARGE_PER_COMBO = 6;
export const CHARGE_PER_DROP = 5;
export const CHARGE_PER_BOMB = 7;

/* ---------------------------------------------------------------- waves */

/**
 * How many rows the stack may stand before the ceiling stops feeding.
 *
 * The feed only ever happens while the board is at most this tall, and a feed
 * adds exactly one row, so the stack can never be pushed across the danger line
 * by the ceiling itself: on the tightest field the line sits about three rows
 * below (see `hold_rows` in game.ts).
 */
export const WAVE_HOLD_ROWS = 9;

/** Bubbles the player must clear before the ceiling slides another row in. */
export const FEED_EVERY = 6;

/* --------------------------------------------------------------- rewards */

/** Coins the shop charges for a bubble. */
export const BOMB_PRICE = 120;
export const RAINBOW_PRICE = 300;
/** Stamps that hand out a free rainbow bubble. */
export const STAMP_GOAL = 5;

/* ---------------------------------------------------------------- layout */

/** Space under the ceiling row reserved for the cannon and the next-bubble slot. */
export const LAUNCH_ZONE = 196;
/**
 * Shortest world the field may shrink to.
 *
 * The deepest board (ten rows) hangs 836 units from the ceiling, and the danger
 * line sits at the world height minus LAUNCH_ZONE; at this height that leaves
 * two rows of air under the deepest board. A shorter window gets side margins
 * instead of a board that opens on the line (see `fitView`).
 */
export const MIN_VIEW_HEIGHT = 1190;
/** Height of the danger line above the cannon. */
export const DEADLINE_GAP = 74;

export const SHOT_SPEED = 3300;

/**
 * Character-bubble portraits cut from the 2026-12-19 KOMI & MOMO close-up sheets.
 *
 * They replace the flat vector faces for the two charged bubbles, the rescue
 * treasure and the living mascots beside the launcher: the game's heroes now
 * show up in the play field itself, not only on the bubble six-pack.
 */
export const CHARS = {
  momoHoodie: './assets/chars/momo_hoodie.webp',
  komiRibbon: './assets/chars/komi_ribbon.webp',
  momoBeret: './assets/chars/momo_beret.webp',
  komiIdol: './assets/chars/komi_idol.webp',
  royal: './assets/chars/royal.webp',
  kingMomo: './assets/chars/king_momo.webp',
  komiFlower: './assets/chars/komi_flower.webp',
  momoGolfer: './assets/chars/momo_golfer.webp',
  komiPrincess: './assets/chars/komi_princess.webp',
  kingKomi: './assets/chars/king_komi.webp',
} as const;

export type CharId = keyof typeof CHARS;

