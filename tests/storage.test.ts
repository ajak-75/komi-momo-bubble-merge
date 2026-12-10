import { describe, expect, it } from 'vitest';
import {
  LEGACY_SAVE_KEY,
  SAVE_KEY,
  bankReward,
  defaultSave,
  loadSave,
  parseSave,
  recordRun,
  rememberLevel,
  spendCoins,
  spendItem,
  writeSave,
} from '../src/core/storage';
import type { Store } from '../src/core/storage';

function memoryStore(initial: Record<string, string> = {}): Store & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key: string) => (key in data ? data[key] : null),
    setItem: (key: string, value: string) => {
      data[key] = value;
    },
  };
}

describe('save file', () => {
  it('starts from defaults when nothing is stored', () => {
    const save = loadSave(memoryStore());
    expect(save.version).toBe(3);
    expect(save.best).toBe(0);
    expect(save.level).toBe(1);
    expect(save.runs).toBe(0);
    expect(save.coins).toBe(0);
    expect(save.items).toEqual({ bomb: 0, rainbow: 0 });
    expect(save.stamps).toBe(0);
    expect(save.settings).toMatchObject({ sfx: true, bgm: true });
  });

  it('round-trips score, stage, wallet and settings', () => {
    const store = memoryStore();
    const save = {
      ...defaultSave(),
      best: 4321,
      level: 7,
      runs: 12,
      coins: 250,
      items: { bomb: 3, rainbow: 1 },
      stamps: 4,
      settings: { sfx: false, bgm: true, lang: 'ko' as const },
    };
    writeSave(store, save);
    expect(store.data[SAVE_KEY]).toBeTruthy();
    expect(loadSave(store)).toEqual(save);
  });

  it('keeps the stars of the older save when it upgrades', () => {
    const store = memoryStore({
      [LEGACY_SAVE_KEY]: JSON.stringify({
        version: 2,
        best: 9000,
        level: 11,
        runs: 6,
        stars: { 1: 3, 2: 2 },
        settings: { sfx: true, bgm: false, lang: 'ko' },
      }),
    });
    const save = loadSave(store);
    expect(save.level).toBe(11);
    expect(save.best).toBe(9000);
    expect(save.stars).toEqual({ 1: 3, 2: 2 });
    // The wallet is new in v3, so it starts empty rather than inventing coins.
    expect(save.coins).toBe(0);
    expect(save.items).toEqual({ bomb: 0, rainbow: 0 });
  });

  it('survives broken json and damaged fields', () => {
    expect(parseSave('not json')).toEqual(defaultSave());
    expect(parseSave('null')).toEqual(defaultSave());
    const repaired = parseSave(
      JSON.stringify({
        best: -5,
        level: 0,
        runs: 'lots',
        coins: -40,
        items: { bomb: 'x', rainbow: 2.9 },
        stamps: 'many',
        settings: { sfx: 'yes', bgm: false, lang: 'fr' },
      }),
    );
    expect(repaired.best).toBe(0);
    expect(repaired.level).toBe(1);
    expect(repaired.runs).toBe(0);
    expect(repaired.coins).toBe(0);
    expect(repaired.items).toEqual({ bomb: 0, rainbow: 2 });
    expect(repaired.stamps).toBe(0);
    expect(repaired.settings.bgm).toBe(false);
    expect(['en', 'ko']).toContain(repaired.settings.lang);
  });

  it('survives a store that throws', () => {
    const store: Store = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(loadSave(store)).toEqual(defaultSave());
    expect(() => writeSave(store, defaultSave())).not.toThrow();
  });

  it('banks a clear reward and spends it again', () => {
    let save = bankReward(defaultSave(), { coins: 150, bomb: 1, rainbow: 0, stamps: 1 });
    expect(save.coins).toBe(150);
    expect(save.items.bomb).toBe(1);
    expect(save.stamps).toBe(1);
    save = spendItem(save, 'bomb');
    expect(save.items.bomb).toBe(0);
    // Spending an empty bag changes nothing, so a tap cannot go negative.
    expect(spendItem(save, 'bomb').items.bomb).toBe(0);
    expect(spendCoins(save, 120).coins).toBe(30);
    expect(spendCoins(save, 999).coins).toBe(0);
  });

  it('records a finished run', () => {
    const save = recordRun({ ...defaultSave(), best: 900, level: 3, runs: 2 }, 1200.7, 4);
    expect(save.best).toBe(1200);
    expect(save.level).toBe(4);
    expect(save.runs).toBe(3);
  });

  it('never lowers the best score or stage mid-run', () => {
    const save = rememberLevel({ ...defaultSave(), best: 900, level: 5, runs: 3 }, 400, 2);
    expect(save.best).toBe(900);
    expect(save.level).toBe(5);
    expect(save.runs).toBe(3);
  });
});
