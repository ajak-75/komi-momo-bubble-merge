import { describe, expect, it } from 'vitest';
import {
  STAGES,
  TOTAL_STAGES,
  buildStageBoard,
  countColor,
  isFinalStage,
  stageSpec,
  supply,
  waveCellCount,
  waveRow,
  waveTreasureCount,
} from '../src/core/stages';
import { findCluster, findFloating, gridView } from '../src/core/match';
import { BUBBLE_RADIUS, ROW_HEIGHT, cellKey, colsInRow } from '../src/core/hex';
import { LAUNCH_ZONE, MIN_VIEW_HEIGHT } from '../src/core/config';

/** The shortest world the renderer ever shows (see `fitView`). */
const SHORTEST_WORLD = MIN_VIEW_HEIGHT;

describe('the twenty-stage road', () => {
  it('is a ladder of exactly twenty numbered stages', () => {
    expect(TOTAL_STAGES).toBe(20);
    expect(STAGES).toHaveLength(20);
    STAGES.forEach((stage, i) => expect(stage.n).toBe(i + 1));
    expect(isFinalStage(19)).toBe(false);
    expect(isFinalStage(20)).toBe(true);
  });

  it('gives every stage a name in both languages, a palette, a wave supply and a par', () => {
    for (const stage of STAGES) {
      expect(stage.name.ko.length).toBeGreaterThan(0);
      expect(stage.name.en.length).toBeGreaterThan(0);
      expect(stage.colors.length).toBeGreaterThanOrEqual(3);
      expect(stage.colors.length).toBeLessThanOrEqual(6);
      expect(new Set(stage.colors).size).toBe(stage.colors.length);
      // A par is the shot count a ★★★ run is measured against: a 20-second
      // opener on stage 1, a couple of minutes by the last act.
      expect(stage.par).toBeGreaterThanOrEqual(10);
      expect(stage.par).toBeLessThanOrEqual(110);
      // Stages 1~3 are the safe warm-up (no forced row); the timer then turns on
      // gently and tightens in bands: 4~8 · 11~9, 9~14 · 8~7, 15~20 · 6~5.
      if (stage.n <= 3) {
        expect(stage.dropEvery, `stage ${stage.n} dropEvery`).toBe(0);
      } else if (stage.n <= 8) {
        expect(stage.dropEvery, `stage ${stage.n} dropEvery`).toBeGreaterThanOrEqual(9);
        expect(stage.dropEvery, `stage ${stage.n} dropEvery`).toBeLessThanOrEqual(11);
      } else if (stage.n <= 14) {
        expect(stage.dropEvery, `stage ${stage.n} dropEvery`).toBeGreaterThanOrEqual(7);
        expect(stage.dropEvery, `stage ${stage.n} dropEvery`).toBeLessThanOrEqual(8);
      } else {
        expect(stage.dropEvery, `stage ${stage.n} dropEvery`).toBeGreaterThanOrEqual(5);
        expect(stage.dropEvery, `stage ${stage.n} dropEvery`).toBeLessThanOrEqual(6);
      }
      expect(stage.waves).toBeGreaterThanOrEqual(5);
      // Enough bubbles to feed the mission, never a five-shot demo.
      expect(supply(stage)).toBeGreaterThanOrEqual(90);
    }
  });

  it('opens on a snappy board that grows deeper and more colourful as the road climbs', () => {
    let prevRows = 0;
    let prevColors = 0;
    for (const stage of STAGES) {
      const rows = stage.pattern.length;
      const cells = buildStageBoard(stage).length;
      // Ten rows is the ceiling of the field, so the deepest board still hangs
      // two rows above the danger line (checked below).
      expect(rows, `stage ${stage.n} rows`).toBeLessThanOrEqual(10);
      if (stage.n <= 3) {
        // The opener: five to six rows, a quick 20~35 second win.
        expect(rows, `stage ${stage.n} rows`).toBeGreaterThanOrEqual(5);
        expect(rows, `stage ${stage.n} rows`).toBeLessThanOrEqual(6);
        expect(cells, `stage ${stage.n} cells`).toBeGreaterThanOrEqual(38);
      } else if (stage.n <= 8) {
        expect(rows, `stage ${stage.n} rows`).toBeGreaterThanOrEqual(7);
        expect(rows, `stage ${stage.n} rows`).toBeLessThanOrEqual(8);
      } else if (stage.n <= 14) {
        expect(rows, `stage ${stage.n} rows`).toBeGreaterThanOrEqual(8);
        expect(rows, `stage ${stage.n} rows`).toBeLessThanOrEqual(9);
      } else {
        expect(rows, `stage ${stage.n} rows`).toBeGreaterThanOrEqual(9);
        expect(rows, `stage ${stage.n} rows`).toBeLessThanOrEqual(10);
      }
      // Depth and palette never shrink along the road.
      expect(rows, `stage ${stage.n} rows step`).toBeGreaterThanOrEqual(prevRows);
      expect(stage.colors.length, `stage ${stage.n} colours step`).toBeGreaterThanOrEqual(prevColors);
      prevRows = rows;
      prevColors = stage.colors.length;
    }
    // 3 → 4 → 5 → 6 colours across the road.
    expect(stageSpec(1).colors.length).toBe(3);
    expect(stageSpec(4).colors.length).toBe(4);
    expect(stageSpec(9).colors.length).toBe(5);
    expect(stageSpec(15).colors.length).toBe(6);
  });

  it('tightens the forced-row timer and mission size along the road', () => {
    for (let n = 5; n <= TOTAL_STAGES; n++) {
      expect(stageSpec(n).dropEvery, `stage ${n} timer`).toBeLessThanOrEqual(stageSpec(n - 1).dropEvery);
    }
    // The opener is a quick win; the last act asks for real work.
    expect(stageSpec(1).goal).toBeLessThanOrEqual(45);
    expect(supply(stageSpec(20))).toBeGreaterThan(supply(stageSpec(1)) * 2);
    expect(stageSpec(14).goal).toBeGreaterThanOrEqual(stageSpec(4).goal);
  });

  it('leaves at least two rows of air above the danger line', () => {
    const deadline = SHORTEST_WORLD - LAUNCH_ZONE;
    for (const stage of STAGES) {
      const lowest = BUBBLE_RADIUS + (stage.pattern.length - 1) * ROW_HEIGHT + BUBBLE_RADIUS;
      expect(deadline - lowest, `stage ${stage.n} clearance`).toBeGreaterThanOrEqual(ROW_HEIGHT * 2 - 1);
    }
  });

  it('keeps every pattern inside the hex lattice', () => {
    for (const stage of STAGES) {
      stage.pattern.forEach((line, row) => {
        expect(line.length).toBe(colsInRow(row));
        expect(line).toMatch(/^[#.*]+$/);
      });
    }
  });

  it('builds a board that hangs from the ceiling with no ready-made triple', () => {
    for (const stage of STAGES) {
      const cells = buildStageBoard(stage);
      expect(cells.length).toBeGreaterThanOrEqual(8);
      expect(findFloating(gridView(cells), 0)).toHaveLength(0);
      const view = gridView(cells);
      const seen = new Set<string>();
      for (const cell of cells) {
        const key = cellKey(cell.row, cell.col);
        if (seen.has(key)) continue;
        const cluster = findCluster(view, cell);
        for (const member of cluster) seen.add(cellKey(member.row, member.col));
        expect(cluster.length).toBeLessThanOrEqual(2);
      }
    }
  });

  it('can keep every mission goal it promises, board plus waves', () => {
    for (const stage of STAGES) {
      const cells = buildStageBoard(stage);
      const total = supply(stage);
      if (stage.mission === 'target') {
        expect(stage.target).toBeDefined();
        expect(stage.colors).toContain(stage.target);
        const share = countColor(cells, stage.target as never);
        // A target asks for most of a colour, not all of it: the last one is
        // always a hunt with whatever the cannon happens to hold. The ceiling
        // keeps dealing that colour, so the goal is measured against the whole
        // supply, not just the opening board.
        expect(share).toBeGreaterThanOrEqual(10);
        expect(stage.goal).toBeLessThanOrEqual(Math.floor(total / stage.colors.length));
      }
      if (stage.mission === 'pop') {
        // The opener can be finished on its own board; from stage 4 on a pop
        // goal asks for more bubbles than the board holds at once — the waves
        // (and the timer rows) are what make it reachable — but never more than
        // the stage can ever deal.
        expect(stage.goal).toBeLessThanOrEqual(total - 8);
        if (stage.n >= 4) expect(stage.goal, `stage ${stage.n} pop goal`).toBeGreaterThan(cells.length);
        else expect(stage.goal, `stage ${stage.n} opener goal`).toBeLessThanOrEqual(cells.length);
      }
      if (stage.mission === 'rescue') {
        const treasures = cells.filter((cell) => cell.treasure).length;
        expect(treasures).toBeGreaterThanOrEqual(2);
        expect(treasures + waveTreasureCount(stage)).toBeGreaterThanOrEqual(stage.goal);
        expect(stage.goal).toBeGreaterThanOrEqual(5);
        expect(stage.goal).toBeLessThanOrEqual(15);
        expect(stage.waveTreasureEvery ?? 0).toBeGreaterThan(0);
      }
    }
  });

  it('deals the same board every replay', () => {
    for (const stage of STAGES) {
      const a = buildStageBoard(stage);
      const b = buildStageBoard(stage);
      expect(a).toEqual(b);
      expect(a.map((cell) => `${cell.row},${cell.col},${cell.color}`)).toEqual(
        b.map((cell) => `${cell.row},${cell.col},${cell.color}`),
      );
    }
  });

  it('feeds the same wave rows every replay', () => {
    for (const stage of STAGES) {
      for (const index of [0, 1, 7]) {
        const row = -1 - index;
        expect(waveRow(stage, index, colsInRow(row))).toEqual(waveRow(stage, index, colsInRow(row)));
        expect(waveRow(stage, index, colsInRow(row)).colors).toHaveLength(colsInRow(row));
      }
    }
  });

  it('keeps the wave supply even across the palette', () => {
    for (const stage of STAGES) {
      const cells = waveCellCount(stage);
      expect(cells).toBeGreaterThan(stage.waves * 6);
      for (const color of stage.colors) {
        let count = 0;
        for (let i = 0; i < stage.waves; i++) {
          const width = colsInRow(-1 - i);
          count += waveRow(stage, i, width).colors.filter((c) => c === color).length;
        }
        // No wave colour is starved, which is what lets a target goal be met.
        expect(count / cells, `stage ${stage.n} ${color}`).toBeGreaterThan(0.08);
      }
    }
  });

  it('clamps stage lookups past the last stage', () => {
    expect(stageSpec(0).n).toBe(1);
    expect(stageSpec(20).n).toBe(20);
    expect(stageSpec(99).n).toBe(20);
  });
});
