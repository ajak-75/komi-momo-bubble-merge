import { describe, expect, it } from 'vitest';
import { STAGES, TOTAL_STAGES, buildStageBoard, countColor, isFinalStage, stageSpec } from '../src/core/stages';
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

  it('gives every stage a name in both languages, a palette and a par', () => {
    for (const stage of STAGES) {
      expect(stage.name.ko.length).toBeGreaterThan(0);
      expect(stage.name.en.length).toBeGreaterThan(0);
      expect(stage.colors.length).toBeGreaterThanOrEqual(3);
      expect(stage.colors.length).toBeLessThanOrEqual(6);
      expect(new Set(stage.colors).size).toBe(stage.colors.length);
      expect(stage.par).toBeGreaterThanOrEqual(3);
      expect(stage.par).toBeLessThanOrEqual(40);
      expect(stage.dropEvery).toBeGreaterThanOrEqual(8);
    }
  });

  it('opens on a roomy board, deeper as the road climbs', () => {
    for (const stage of STAGES) {
      const rows = stage.pattern.length;
      const cells = buildStageBoard(stage).length;
      // Ten rows is the ceiling of the field, so the deepest board still hangs
      // two rows above the danger line (checked below).
      expect(rows, `stage ${stage.n} rows`).toBeLessThanOrEqual(10);
      if (stage.n <= 3) {
        expect(rows, `stage ${stage.n} rows`).toBeGreaterThanOrEqual(4);
        expect(cells, `stage ${stage.n} cells`).toBeGreaterThanOrEqual(30);
      } else if (stage.n <= 12) {
        expect(rows, `stage ${stage.n} rows`).toBeGreaterThanOrEqual(6);
      } else {
        expect(rows, `stage ${stage.n} rows`).toBeGreaterThanOrEqual(8);
      }
    }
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

  it('can keep every mission goal on the board it deals', () => {
    for (const stage of STAGES) {
      const cells = buildStageBoard(stage);
      if (stage.mission === 'target') {
        expect(stage.target).toBeDefined();
        expect(stage.colors).toContain(stage.target);
        const share = countColor(cells, stage.target as never);
        // A target asks for most of a colour, not all of it: the last one is
        // always a hunt with whatever the cannon happens to hold.
        expect(share).toBeGreaterThanOrEqual(stage.goal);
        expect(stage.goal).toBeLessThanOrEqual(share - 1);
      }
      if (stage.mission === 'pop') {
        expect(cells.length).toBeGreaterThanOrEqual(stage.goal);
      }
      if (stage.mission === 'rescue') {
        const treasures = cells.filter((cell) => cell.treasure).length;
        expect(treasures).toBe(stage.goal);
        expect(stage.goal).toBeGreaterThanOrEqual(2);
        expect(stage.goal).toBeLessThanOrEqual(5);
      }
      if (stage.mission === 'clear') {
        expect(cells.length).toBeLessThanOrEqual(24);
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

  it('clamps stage lookups past the last stage', () => {
    expect(stageSpec(0).n).toBe(1);
    expect(stageSpec(20).n).toBe(20);
    expect(stageSpec(99).n).toBe(20);
  });
});
