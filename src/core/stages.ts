/**
 * The twenty stages of the road.
 *
 * A stage is a hand-planned starting board plus a **wave supply**: the board
 * opens eight to ten rows deep, and every time the player has dug it back down
 * to the hold height the ceiling slides one more row in from above. That is what
 * makes a round long — a stage carries enough bubbles for 40 to 100 shots
 * (roughly 1,400–4,000 bubbles of mission work over the road) instead of the
 * four or five shots a single static board lasted.
 *
 * The wave is strictly on the player's side: a new row only ever comes down
 * while the stack is at most `WAVE_HOLD_ROWS` tall, so the ceiling can never push
 * the board onto the danger line by itself. The only way to lose is to keep
 * dropping bubbles faster than the mission needs them.
 *
 * Each stage carries one concrete mission (pop a colour, pop N bubbles, free the
 * treasure) and no score gate and no shot limit. From stage 4 on a forced-row
 * timer (`dropEvery`) adds pace — 11→9 on 4~8, 8→7 on 9~14, 6→5 on 15~20 — and
 * it only slides a row while three rows of air remain above the danger line, so
 * it can never bury the player by itself. The only way to lose is the danger
 * line, which keeps every stage winnable and leaves the score as a pure reward.
 *
 * The road is a deliberate ramp: stage 1 is a 20-second warm-up (6 rows, 3
 * colours, no timer), depth and palette grow to 10 rows and 6 colours, and the
 * timer tightens to one row every 5 shots by stage 20.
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
  /** Rows the ceiling feeds from above as the board thins. */
  waves: number;
  /** Every Nth fed row carries a treasure (rescue stages). */
  waveTreasureEvery?: number;
  /** Shots between two forced ceiling rows; 0 turns the timer off. */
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

const FULL8 = '########';
const FULL7 = '#######';

export const STAGES: StageSpec[] = [
  {
    n: 1,
    name: { ko: '첫 발사', en: 'First Shot' },
    // Six airy rows and a goal the opening board can finish: the first stage
    // is a 20-second hook, not a chore.
    pattern: [FULL8, FULL7, FULL8, FULL7, FULL8, FULL7],
    colors: [PINK, MINT, SKY],
    mission: 'pop',
    goal: 38,
    waves: 7,
    dropEvery: 0,
    par: 14,
    seed: 1011,
  },
  {
    n: 2,
    name: { ko: '솜사탕 언덕', en: 'Cotton Candy Hill' },
    pattern: [FULL8, FULL7, FULL8, FULL7, FULL8, FULL7],
    colors: [PINK, MINT, SKY],
    mission: 'pop',
    goal: 42,
    waves: 8,
    dropEvery: 0,
    par: 15,
    seed: 2022,
  },
  {
    n: 3,
    name: { ko: '보물 지킴이', en: 'Treasure Keeper' },
    // The first rescue: five treasures on the board, the ceiling brings the
    // sixth. Still no drop timer — stage 1~3 are the safe warm-up.
    pattern: [FULL8, FULL7, '##*##*##', '#*##*##', FULL8, '###*###'],
    colors: [PINK, MINT, SKY],
    mission: 'rescue',
    goal: 6,
    waves: 9,
    waveTreasureEvery: 3,
    dropEvery: 0,
    par: 18,
    seed: 3033,
  },
  {
    n: 4,
    name: { ko: '무지개 다리', en: 'Rainbow Bridge' },
    // Four colours and the first gentlest timer: one forced row every 11 shots.
    pattern: [FULL8, FULL7, FULL8, FULL7, FULL8, FULL7, FULL8],
    colors: [PINK, MINT, SKY, VIOLET],
    mission: 'target',
    target: MINT,
    goal: 22,
    waves: 12,
    dropEvery: 11,
    par: 26,
    seed: 4044,
  },
  {
    n: 5,
    name: { ko: '별똥별', en: 'Shooting Star' },
    pattern: [FULL8, FULL7, '###..###', FULL7, '##....##', FULL7, '###..###'],
    colors: [PINK, MINT, SKY, VIOLET],
    mission: 'pop',
    goal: 58,
    waves: 12,
    dropEvery: 11,
    par: 18,
    seed: 5055,
  },
  {
    n: 6,
    name: { ko: '두근두근', en: 'Heartbeat' },
    pattern: ['.##..##.', FULL7, '##*##*##', '#*##*##', '###*####', FULL7, FULL8],
    colors: [PINK, MINT, SKY, VIOLET],
    mission: 'rescue',
    goal: 6,
    waves: 14,
    waveTreasureEvery: 4,
    dropEvery: 10,
    par: 42,
    seed: 6066,
  },
  {
    n: 7,
    name: { ko: '달콤한 벽', en: 'Sweet Wall' },
    pattern: [FULL8, FULL7, '###..###', FULL7, '########', FULL7, '###..###'],
    colors: [RED, MINT, SKY, VIOLET],
    mission: 'target',
    target: RED,
    goal: 24,
    waves: 14,
    dropEvery: 10,
    par: 30,
    seed: 7077,
  },
  {
    n: 8,
    name: { ko: '말끔 정리', en: 'Tidy Up' },
    pattern: ['..####..', '..####.', '..####..', '..####.', '..####..', '..####.', '..####..'],
    colors: [PINK, MINT, SKY, VIOLET],
    mission: 'pop',
    goal: 58,
    waves: 14,
    dropEvery: 9,
    par: 20,
    seed: 8088,
  },
  {
    n: 9,
    name: { ko: '구름 위 산책', en: 'Cloud Walk' },
    // Five colours from here on.
    pattern: [FULL8, FULL7, FULL8, FULL7, FULL8, FULL7, FULL8, FULL7],
    colors: [PINK, RED, MINT, VIOLET, SKY],
    mission: 'pop',
    goal: 92,
    waves: 18,
    dropEvery: 8,
    par: 42,
    seed: 9099,
  },
  {
    n: 10,
    name: { ko: '반짝 보물섬', en: 'Treasure Isle' },
    pattern: [FULL8, FULL7, '##*##*##', '#*##*##', FULL8, '###*###', FULL8, FULL7],
    colors: [PINK, RED, MINT, SKY, VIOLET],
    mission: 'rescue',
    goal: 7,
    waves: 18,
    waveTreasureEvery: 4,
    dropEvery: 8,
    par: 70,
    seed: 1110,
  },
  {
    n: 11,
    name: { ko: '민트 초원', en: 'Mint Meadow' },
    pattern: [FULL8, FULL7, FULL8, FULL7, FULL8, FULL7, FULL8, FULL7],
    colors: [PINK, RED, MINT, SKY, VIOLET],
    mission: 'target',
    target: MINT,
    goal: 22,
    waves: 20,
    dropEvery: 8,
    par: 56,
    seed: 1211,
  },
  {
    n: 12,
    name: { ko: '별빛 계단', en: 'Starlit Stairs' },
    pattern: [FULL8, '.######', FULL8, '..#####', FULL8, '...####', FULL8, '....###'],
    colors: [PINK, RED, MINT, SKY, VIOLET],
    mission: 'pop',
    goal: 92,
    waves: 20,
    dropEvery: 7,
    par: 40,
    seed: 1312,
  },
  {
    n: 13,
    name: { ko: '유리 정원', en: 'Glass Garden' },
    pattern: ['..#####.', '..#####', '..#####.', '..#####', '..#####.', '..#####', '..#####.', '..#####'],
    colors: [PINK, RED, MINT, SKY, VIOLET],
    mission: 'pop',
    goal: 94,
    waves: 22,
    dropEvery: 7,
    par: 44,
    seed: 1413,
  },
  {
    n: 14,
    name: { ko: '노을 언덕', en: 'Sunset Hill' },
    pattern: [FULL8, FULL7, FULL8, FULL7, FULL8, FULL7, FULL8, FULL7, FULL8],
    colors: [PINK, RED, MINT, SKY, VIOLET],
    mission: 'target',
    target: SKY,
    goal: 22,
    waves: 22,
    dropEvery: 7,
    par: 68,
    seed: 1514,
  },
  {
    n: 15,
    name: { ko: '무지개 동굴', en: 'Rainbow Cave' },
    // Nine rows, six colours and the timer at 6: the last act starts here.
    pattern: [FULL8, FULL7, '##*##*##', '#*#*#*#', '###*####', FULL7, '*#*#*#*#', FULL7, FULL8],
    colors: [PINK, RED, MINT, SKY, VIOLET, GOLD],
    mission: 'rescue',
    goal: 9,
    waves: 24,
    waveTreasureEvery: 5,
    dropEvery: 6,
    par: 58,
    seed: 1615,
  },
  {
    n: 16,
    name: { ko: '달빛 성', en: 'Moonlit Castle' },
    pattern: [FULL8, FULL7, FULL8, FULL7, FULL8, FULL7, FULL8, FULL7, FULL8],
    colors: [PINK, RED, MINT, SKY, VIOLET, GOLD],
    mission: 'pop',
    goal: 112,
    waves: 26,
    dropEvery: 6,
    par: 56,
    seed: 1716,
  },
  {
    n: 17,
    name: { ko: '황금 미로', en: 'Golden Maze' },
    pattern: ['########', '#######', '###..###', '#######', '###..###', '#######', '###..###', '#######', '########'],
    colors: [PINK, RED, MINT, SKY, VIOLET, GOLD],
    mission: 'target',
    target: GOLD,
    goal: 22,
    waves: 28,
    dropEvery: 6,
    par: 90,
    seed: 1817,
  },
  {
    n: 18,
    name: { ko: '얼음 호수', en: 'Frozen Lake' },
    pattern: ['..####..', '..####.', '..####..', '..####.', '..####..', '..####.', '..####..', '..####.', '..####..', '..####.'],
    colors: [PINK, RED, MINT, SKY, VIOLET, GOLD],
    mission: 'pop',
    goal: 120,
    waves: 30,
    dropEvery: 6,
    par: 54,
    seed: 1918,
  },
  {
    n: 19,
    name: { ko: '별의 탑', en: 'Tower of Stars' },
    pattern: [FULL8, FULL7, FULL8, FULL7, FULL8, FULL7, FULL8, FULL7, FULL8, FULL7],
    colors: [PINK, RED, MINT, SKY, VIOLET, GOLD],
    mission: 'pop',
    goal: 132,
    waves: 32,
    dropEvery: 5,
    par: 74,
    seed: 2019,
  },
  {
    n: 20,
    name: { ko: '왕관의 방', en: 'Crown Chamber' },
    pattern: [FULL8, '*#*#*#*', FULL8, '#*#*#*#', '*#*#*#*#', FULL7, FULL8, FULL7, FULL8, FULL7],
    colors: [PINK, RED, MINT, SKY, VIOLET, GOLD],
    mission: 'rescue',
    goal: 10,
    waves: 34,
    waveTreasureEvery: 6,
    dropEvery: 5,
    par: 70,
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
 * singles and its colours stay in even shares. A second pass then nudges cells
 * to a neighbour's colour, but only when that makes a pair of exactly two:
 * pairs are the little gifts a first shot can pop, and refusing every 3-cluster
 * keeps anything from being dead on arrival.
 *
 * The pair pass is juicier on the early stages (62% of cells, two passes on
 * stages 1~4) so the opening boards read as friendly clusters and almost every
 * shot has a pop waiting; it settles to the original 42% by stage 9. The
 * no-triple invariant never changes — a pair plus the shot bubble is the pop.
 */
export function buildStageBoard(spec: StageSpec): StageCell[] {
  const pairRate = spec.n <= 4 ? 0.62 : spec.n <= 8 ? 0.52 : 0.42;
  const passes = spec.n <= 4 ? 2 : 1;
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

  for (let pass = 0; pass < passes; pass++) {
    for (const cell of cells) {
      if (rng.next() > pairRate) continue;
      if (pass > 0 && clusterAt(cell).length !== 1) continue;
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

export interface WaveRowSpec {
  colors: ColorId[];
  /** Column holding a treasure bubble in this row, when the stage places one. */
  treasureCol: number | null;
}

/**
 * The colours of the `index`-th row the ceiling feeds.
 *
 * A fed row lands at `topRow - 1`, so its width follows the row index of the
 * board (8 cells on an even row, 7 on an odd one). Colours run as a diagonal
 * stripe with a little seeded drift, which keeps a wave from arriving as one
 * solid block of a single colour. Same stage, same wave, every replay.
 */
export function waveRow(spec: StageSpec, index: number, cols: number): WaveRowSpec {
  const row = -1 - index;
  const width = Math.max(1, Math.min(colsInRow(row), cols));
  const rng = createRng((spec.seed * 7919 + (index + 1) * 104729) >>> 0);
  const palette = spec.colors;
  const offset = Math.floor(rng.next() * palette.length);
  const colors: ColorId[] = [];
  for (let col = 0; col < width; col++) {
    const drift = rng.next() < 0.3 ? (rng.next() < 0.5 ? -1 : 1) : 0;
    const idx = (((offset + col + drift) % palette.length) + palette.length) % palette.length;
    colors.push(palette[idx]);
  }
  const every = spec.waveTreasureEvery ?? 0;
  const treasureCol = every > 0 && index % every === 0 ? Math.floor(width / 2) : null;
  return { colors, treasureCol };
}

/** Bubbles every wave row of a stage brings in total. */
export function waveCellCount(spec: StageSpec): number {
  let total = 0;
  for (let i = 0; i < spec.waves; i++) total += colsInRow(-1 - i);
  return total;
}

/** Treasures the fed rows carry, so a rescue goal can be checked against supply. */
export function waveTreasureCount(spec: StageSpec): number {
  const every = spec.waveTreasureEvery ?? 0;
  if (every <= 0) return 0;
  let total = 0;
  for (let i = 0; i < spec.waves; i++) if (i % every === 0) total += 1;
  return total;
}

/** Bubbles a stage can ever put on the board, start plus waves. */
export function supply(spec: StageSpec): number {
  return buildStageBoard(spec).length + waveCellCount(spec);
}
