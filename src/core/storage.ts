import type { Lang } from './types';

export interface Settings {
  sfx: boolean;
  bgm: boolean;
  lang: Lang;
}

/** The charged bubbles the player owns, spent from the launcher. */
export interface ItemBag {
  bomb: number;
  rainbow: number;
}

export interface SaveData {
  version: 3;
  best: number;
  /** Highest stage reached, so the menu can offer "continue". */
  level: number;
  runs: number;
  /** Best ★ per stage, keyed by stage number ("3": 2 means stage 3 got ★★). */
  stars: Record<string, number>;
  /** Gold coins banked from stage clears; spent in the menu shop. */
  coins: number;
  items: ItemBag;
  /** Stamps collected, one per clear (every fifth pays a rainbow bubble). */
  stamps: number;
  settings: Settings;
}

export interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const SAVE_KEY = 'kmb.save.v3';
/** The save written by the previous build, read once so nobody loses progress. */
export const LEGACY_SAVE_KEY = 'kmb.save.v2';

export function defaultLang(): Lang {
  try {
    const nav = typeof navigator !== 'undefined' ? navigator.language : '';
    return nav.toLowerCase().startsWith('ko') ? 'ko' : 'en';
  } catch {
    return 'en';
  }
}

export function defaultSave(): SaveData {
  return {
    version: 3,
    best: 0,
    level: 1,
    runs: 0,
    stars: {},
    coins: 0,
    items: { bomb: 0, rainbow: 0 },
    stamps: 0,
    settings: { sfx: true, bgm: true, lang: defaultLang() },
  };
}

/** Keeps only whole stages with 1..3 stars; anything odd is dropped. */
function cleanStars(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!value || typeof value !== 'object') return out;
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const stage = Math.floor(Number(key));
    const stars = Math.floor(Number(raw));
    if (!Number.isFinite(stage) || stage < 1) continue;
    if (!Number.isFinite(stars) || stars < 1) continue;
    out[String(stage)] = Math.min(3, stars);
  }
  return out;
}

function cleanNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function cleanItems(value: unknown): ItemBag {
  const bag = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const count = (raw: unknown): number => {
    const n = Math.floor(Number(raw));
    return Number.isFinite(n) && n > 0 ? Math.min(99, n) : 0;
  };
  return { bomb: count(bag.bomb), rainbow: count(bag.rainbow) };
}

/** Parses a save file, tolerating missing, damaged or older fields. */
export function parseSave(raw: string | null): SaveData {
  const base = defaultSave();
  if (!raw) return base;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return base;
  }
  if (!parsed || typeof parsed !== 'object') return base;
  const obj = parsed as Record<string, unknown>;
  const settings = (obj.settings ?? {}) as Record<string, unknown>;
  const lang = settings.lang === 'ko' ? 'ko' : settings.lang === 'en' ? 'en' : base.settings.lang;
  return {
    version: 3,
    best: cleanNumber(obj.best),
    level: Math.max(1, cleanNumber(obj.level) || 1),
    runs: cleanNumber(obj.runs),
    stars: cleanStars(obj.stars),
    coins: cleanNumber(obj.coins),
    items: cleanItems(obj.items),
    stamps: cleanNumber(obj.stamps),
    settings: {
      sfx: typeof settings.sfx === 'boolean' ? settings.sfx : base.settings.sfx,
      bgm: typeof settings.bgm === 'boolean' ? settings.bgm : base.settings.bgm,
      lang,
    },
  };
}

/**
 * Reads the save, falling back to the v2 file of the previous build once.
 *
 * The v2 file has no wallet, so the player keeps their stars and stage and
 * starts the shop with empty pockets rather than losing the road.
 */
export function loadSave(store: Store): SaveData {
  try {
    const raw = store.getItem(SAVE_KEY);
    if (raw) return parseSave(raw);
    return parseSave(store.getItem(LEGACY_SAVE_KEY));
  } catch {
    return defaultSave();
  }
}

export function writeSave(store: Store, data: SaveData): void {
  try {
    store.setItem(SAVE_KEY, JSON.stringify(data));
  } catch {
    /* private mode / quota — the session still works, it just is not remembered */
  }
}

export function starsOf(save: SaveData, stage: number): number {
  const value = save.stars[String(Math.max(1, Math.floor(stage)))];
  return typeof value === 'number' ? Math.max(0, Math.min(3, value)) : 0;
}

export function totalStars(save: SaveData): number {
  return Object.values(save.stars).reduce((sum, n) => sum + (Number.isFinite(n) ? n : 0), 0);
}

/** Keeps the best ★ a stage has ever earned. */
export function recordStars(save: SaveData, stage: number, stars: number): SaveData {
  const key = String(Math.max(1, Math.floor(stage)));
  const earned = Math.max(0, Math.min(3, Math.floor(stars)));
  if (earned <= starsOf(save, stage)) return save;
  return { ...save, stars: { ...save.stars, [key]: earned } };
}

/** Records a finished run: best score and the furthest stage reached. */
export function recordRun(save: SaveData, score: number, level: number): SaveData {
  return {
    ...save,
    best: Math.max(save.best, Math.floor(score)),
    level: Math.max(save.level, Math.floor(level)),
    runs: save.runs + 1,
  };
}

/** Saves progress in the middle of a run (leaving the tab, pausing). */
export function rememberLevel(save: SaveData, score: number, level: number): SaveData {
  return {
    ...save,
    best: Math.max(save.best, Math.floor(score)),
    level: Math.max(save.level, Math.floor(level)),
  };
}

/** Banks a clear reward into the wallet. */
export function bankReward(
  save: SaveData,
  reward: { coins: number; bomb: number; rainbow: number; stamps: number },
): SaveData {
  return {
    ...save,
    coins: save.coins + Math.max(0, Math.floor(reward.coins)),
    items: {
      bomb: Math.min(99, save.items.bomb + Math.max(0, Math.floor(reward.bomb))),
      rainbow: Math.min(99, save.items.rainbow + Math.max(0, Math.floor(reward.rainbow))),
    },
    stamps: save.stamps + Math.max(0, Math.floor(reward.stamps)),
  };
}

/** Takes one bubble out of the bag; the save is unchanged when the bag is empty. */
export function spendItem(save: SaveData, kind: 'bomb' | 'rainbow'): SaveData {
  if (save.items[kind] <= 0) return save;
  return { ...save, items: { ...save.items, [kind]: save.items[kind] - 1 } };
}

/** Coins paid for a purchased bubble (the caller checks the price first). */
export function spendCoins(save: SaveData, coins: number): SaveData {
  return { ...save, coins: Math.max(0, save.coins - Math.max(0, Math.floor(coins))) };
}
