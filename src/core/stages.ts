/**
 * The twenty stages of the road.
 *
 * A stage used to be "the endless curve, one rung harder". Now the whole game
 * is a ladder of twenty hand-planned boards that ends: stage 1 is a two-row
 * hello, stage 20 is the crown. Every board is a pattern (so the silhouette is
 * designed, not random), filled with a seeded generator so a stage looks the
 * same every time it is replayed — a player can learn a stage instead of
 * re-rolling it.
 *
 * Each stage carries one concrete mission (pop a colour, pop N bubbles, free
 * the treasure, or empty the board) and nothing else: no score gate, no shot
 * limit. The only way to lose is to let the stack cross the danger line, which
 * keeps every stage winnable and leaves the score as a pure reward.
 */

import { cellKey, colsInRow, neighbors, rowOffset } from './hex';
import { createRng } from './rng';
import type { ColorId } from './types';

export const TOTAL_STAGES = 20;

export type StageMission = 'target' | 'pop' | 'rescue' | 'clear';

export interface StageSpec {
  /** 1-based stage number. */
  n: number;
  name: { ko: string; en: string };
  /**
   * Board silhouette, one string per row. Even rows hold 8 cells, odd rows 7.
   * `#` = bubble, `.` = empty, `*` = bubble holding the treasure.
   */
  pattern: string[];
  /** Colours the stage deals with. */
  colors: ColorId[];
  mission: StageMission;
  /** Colour a `target` stage asks to clear. */
  target?: ColorId;
  /** Bubbles to pop (target / pop) or treasures to free (rescue). */
  goal: number;
  /** Shots between two ceiling rows coming down. */
  dropEvery: number;
  /** Shots that still earn ★★★. */
  par: number;
  /** Board seed: same seed, same stage, every replay. */
  seed: number;
}

const PINK: ColorId = 'pink';
const MINT: ColorId = 'mint';
const SKY: ColorId = 'sky';
const VIOLET: ColorId = 'violet';
const RED: ColorId = 'red';
const GOLD: ColorId = 'gold';

export const STAGES: StageSpec[] = [
  {
    n: 1,
    name: { ko: '첫 발사', en: 'First Shot' },
    pattern: ['########', '#######'],
    colors: [PINK, MINT, SKY],
    mission: 'target',
    target: PINK,
    goal: 3,
    dropEvery: 12,
    par: 6,
    seed: 1011,
  },
  {
    n: 2,
    name: { ko: '솜사탕 언덕', en: 'Cotton Candy Hill' },
    pattern: ['########', '#######', '########'],
    colors: [PINK, MINT, SKY],
    mission: 'pop',
    goal: 12,
    dropEvery: 12,
    par: 7,
    seed: 2022,
  },
  {
    n: 3,
    name: { ko: '보물 지킴이', en: 'Treasure Keeper' },
    pattern: ['########', '#######', '...*....'],
    colors: [PINK, MINT, SKY],
    mission: 'rescue',
    goal: 1,
    dropEvery: 11,
    par: 5,
    seed: 3033,
  },
  {
    n: 4,
    name: { ko: '무지개 다리', en: 'Rainbow Bridge' },
    pattern: ['########', '#######', '########', '#######'],
    colors: [PINK, MINT, SKY, VIOLET],
    mission: 'target',
    target: MINT,
    goal: 6,
    dropEvery: 11,
    par: 7,
    seed: 4044,
  },
  {
    n: 5,
    name: { ko: '별똥별', en: 'Shooting Star' },
    pattern: ['########', '.#.###.', '########', '..#####'],
    colors: [PINK, MINT, SKY, VIOLET],
    mission: 'pop',
    goal: 18,
    dropEvery: 10,
    par: 9,
    seed: 5055,
  },
  {
    n: 6,
    name: { ko: '두근두근', en: 'Heartbeat' },
    pattern: ['.##..##.', '#..##..', '.######.', '..#*#..'],
    colors: [PINK, MINT, SKY, VIOLET],
    mission: 'rescue',
    goal: 1,
    dropEvery: 10,
    par: 9,
    seed: 6066,
  },
  {
    n: 7,
    name: { ko: '달콤한 벽', en: 'Sweet Wall' },
    pattern: ['########', '#######', '###..###', '#######'],
    colors: [RED, MINT, SKY, VIOLET],
    mission: 'target',
    target: RED,
    goal: 6,
    dropEvery: 10,
    par: 8,
    seed: 7077,
  },
  {
    n: 8,
    name: { ko: '말끔 정리', en: 'Tidy Up' },
    pattern: ['..####..', '..####.'],
    colors: [PINK, MINT, SKY, VIOLET],
    mission: 'clear',
    goal: 0,
    dropEvery: 30,
    par: 9,
    seed: 8088,
  },
  {
    n: 9,
    name: { ko: '구름 위 산책', en: 'Cloud Walk' },
    pattern: ['########', '#######', '########', '#######', '########'],
    colors: [PINK, RED, MINT, VIOLET],
    mission: 'pop',
    goal: 22,
    dropEvery: 10,
    par: 14,
    seed: 9099,
  },
  {
    n: 10,
    name: { ko: '반짝 보물섬', en: 'Treasure Isle' },
    pattern: ['########', '#######', '########', '#..#..#', '.*....*.'],
    colors: [PINK, RED, MINT, SKY],
    mission: 'rescue',
    goal: 2,
    dropEvery: 10,
    par: 7,
    seed: 1110,
  },
  {
    n: 11,
    name: { ko: '민트 초원', en: 'Mint Meadow' },
    pattern: ['########', '#######', '########', '#######', '########'],
    colors: [PINK, RED, MINT, SKY, VIOLET],
    mission: 'target',
    target: MINT,
    goal: 6,
    dropEvery: 9,
    par: 11,
    seed: 1211,
  },
  {
    n: 12,
    name: { ko: '별빛 계단', en: 'Starlit Stairs' },
    pattern: ['########', '.#.###.', '########', '###.###', '########'],
    colors: [PINK, RED, MINT, SKY, VIOLET],
    mission: 'pop',
    goal: 24,
    dropEvery: 9,
    par: 14,
    seed: 1312,
  },
  {
    n: 13,
    name: { ko: '유리 정원', en: 'Glass Garden' },
    pattern: ['..####..', '..####.', '..####..', '..####.', '...##...'],
    colors: [PINK, RED, MINT, SKY],
    mission: 'pop',
    goal: 14,
    dropEvery: 10,
    par: 9,
    seed: 1413,
  },
  {
    n: 14,
    name: { ko: '노을 언덕', en: 'Sunset Hill' },
    pattern: ['########', '#######', '########', '#######', '########', '#######'],
    colors: [PINK, RED, MINT, SKY, VIOLET],
    mission: 'target',
    target: SKY,
    goal: 7,
    dropEvery: 9,
    par: 9,
    seed: 1514,
  },
  {
    n: 15,
    name: { ko: '무지개 동굴', en: 'Rainbow Cave' },
    pattern: ['########', '#######', '########', '#..#..#', '########', '.*...*.'],
    colors: [PINK, RED, MINT, SKY, VIOLET],
    mission: 'rescue',
    goal: 2,
    dropEvery: 9,
    par: 13,
    seed: 1615,
  },
  {
    n: 16,
    name: { ko: '달빛 성', en: 'Moonlit Castle' },
    pattern: ['########', '#######', '########', '#######', '########', '#######'],
    colors: [PINK, RED, MINT, SKY, VIOLET, GOLD],
    mission: 'pop',
    goal: 26,
    dropEvery: 8,
    par: 16,
    seed: 1716,
  },
  {
    n: 17,
    name: { ko: '황금 미로', en: 'Golden Maze' },
    pattern: ['########', '#######', '###..###', '#######', '###..###', '#######'],
    colors: [PINK, RED, MINT, SKY, VIOLET, GOLD],
    mission: 'target',
    target: GOLD,
    goal: 6,
    dropEvery: 8,
    par: 14,
    seed: 1817,
  },
  {
    n: 18,
    name: { ko: '얼음 호수', en: 'Frozen Lake' },
    pattern: ['..####..', '..####.', '..####..', '..####.', '..####..', '...##..'],
    colors: [PINK, RED, MINT, SKY, VIOLET],
    mission: 'pop',
    goal: 17,
    dropEvery: 9,
    par: 11,
    seed: 1918,
  },
  {
    n: 19,
    name: { ko: '별의 탑', en: 'Tower of Stars' },
    pattern: ['########', '#######', '########', '#######', '########', '#######', '########'],
    colors: [PINK, RED, MINT, SKY, VIOLET, GOLD],
    mission: 'pop',
    goal: 30,
    dropEvery: 8,
    par: 13,
    seed: 2019,
  },
  {
    n: 20,
    name: { ko: '왕관의 방', en: 'Crown Chamber' },
    pattern: ['########', '#######', '########', '#######', '###..###', '.*.....'],
    colors: [PINK, RED, MINT, SKY, VIOLET, GOLD],
    mission: 'rescue',
    goal: 1,
    dropEvery: 8,
    par: 11,
    seed: 2120,
  },
];

export function stageSpec(n: number): StageSpec {
  const idx = Math.min(STAGES.length, Math.max(1, Math.floor(n) || 1)) - 1;
  return STAGES[idx];
}

export function isFinalStage(n: number): boolean {
  return Math.floor(n) >= TOTAL_STAGES;
}

export interface StageCell {
  row: number;
  col: number;
  color: ColorId;
  treasure?: boolean;
}

/**
 * Cells a stage starts with — the pattern, coloured by the seeded generator.
 *
 * The fill is a diagonal stripe (`col + 2·row`), which in this hex lattice never
 * puts two touching bubbles in the same colour, so the board opens as clean
 * singles and its colours stay in even shares. A second pass then nudges about
 * 40% of the cells to a neighbour's colour, but only when that makes a pair of
 * exactly two: pairs are the little gifts a first shot can pop, and refusing
 * every 3-cluster keeps anything from being dead on arrival.
 */
export function buildStageBoard(spec: StageSpec): StageCell[] {
  const palette = spec.colors;
  const rng = createRng(spec.seed);
  const cells: StageCell[] = [];
  const byCell = new Map<string, StageCell>();

  for (let row = 0; row < spec.pattern.length; row++) {
    const line = spec.pattern[row] ?? '';
    for (let col = 0; col < colsInRow(row); col++) {
      const mark = line[col];
      if (mark !== '#' && mark !== '*') continue;
      const color = palette[(col + row * 2 + rowOffset(row) + spec.seed) % palette.length];
      const cell: StageCell = { row, col, color, treasure: mark === '*' ? true : undefined };
      cells.push(cell);
      byCell.set(cellKey(row, col), cell);
    }
  }

  const clusterAt = (start: StageCell): StageCell[] => {
    const seen = new Set<string>([cellKey(start.row, start.col)]);
    const out: StageCell[] = [start];
    const queue: StageCell[] = [start];
    while (queue.length) {
      const cur = queue.pop() as StageCell;
      for (const [row, col] of neighbors(cur.row, cur.col)) {
        const next = byCell.get(cellKey(row, col));
        if (!next || next.color !== start.color) continue;
        const key = cellKey(row, col);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(next);
        queue.push(next);
      }
    }
    return out;
  };

  for (const cell of cells) {
    if (rng.next() > 0.42) continue;
    const around = neighbors(cell.row, cell.col)
      .map(([row, col]) => byCell.get(cellKey(row, col)))
      .filter((b): b is StageCell => Boolean(b));
    if (around.length === 0) continue;
    const target = around[Math.floor(rng.next() * around.length)];
    if (target.color === cell.color) continue;
    const before = cell.color;
    cell.color = target.color;
    if (clusterAt(cell).length !== 2) cell.color = before;
  }

  // Keep the colours in even shares so a target stage can promise a count.
  const quota = Math.floor(cells.length / palette.length);
  const countOf = (color: ColorId): number => cells.filter((c) => c.color === color).length;
  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (const color of palette) {
      let need = quota - countOf(color);
      if (need <= 0) continue;
      for (const cell of cells) {
        if (need <= 0) break;
        if (cell.color === color) continue;
        if (countOf(cell.color) <= quota) continue;
        if (clusterAt(cell).length > 1) continue;
        const before = cell.color;
        cell.color = color;
        if (clusterAt(cell).length > 2) cell.color = before;
        else {
          need -= 1;
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  return cells;
}

/** How many of a stage's starting bubbles wear `color`. */
export function countColor(cells: readonly StageCell[], color: ColorId): number {
  return cells.filter((c) => c.color === color).length;
}
