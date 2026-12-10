import type { Lang } from './types';

export interface Settings {
  sfx: boolean;
  bgm: boolean;
  lang: Lang;
}

export interface SaveData {
  version: 2;
  best: number;
  /** Highest stage reached, so the menu can offer "continue". */
  level: number;
  runs: number;
  /** Best ★ per stage, keyed by stage number ("3": 2 means stage 3 got ★★). */
  stars: Record<string, number>;
  settings: Settings;
}

export interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const SAVE_KEY = 'kmb.save.v2';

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
    version: 2,
    best: 0,
    level: 1,
    runs: 0,
    stars: {},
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
    version: 2,
    best: cleanNumber(obj.best),
    level: Math.max(1, cleanNumber(obj.level) || 1),
    runs: cleanNumber(obj.runs),
    stars: cleanStars(obj.stars),
    settings: {
      sfx: typeof settings.sfx === 'boolean' ? settings.sfx : base.settings.sfx,
      bgm: typeof settings.bgm === 'boolean' ? settings.bgm : base.settings.bgm,
      lang,
    },
  };
}

export function loadSave(store: Store): SaveData {
  try {
    return parseSave(store.getItem(SAVE_KEY));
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
