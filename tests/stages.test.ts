import { describe, expect, it } from 'vitest';
import { STAGES, TOTAL_STAGES, buildStageBoard, countColor, isFinalStage, stageSpec } from '../src/core/stages';
import { findCluster, findFloating, gridView } from '../src/core/match';
import { cellKey, colsInRow } from '../src/core/hex';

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
      expect(stage.par).toBeLessThanOrEqual(18);
      expect(stage.dropEvery).toBeGreaterThanOrEqual(8);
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
        expect(countColor(cells, stage.target as never)).toBeGreaterThanOrEqual(stage.goal);
      }
      if (stage.mission === 'pop') {
        expect(cells.length).toBeGreaterThanOrEqual(stage.goal);
      }
      if (stage.mission === 'rescue') {
        const treasures = cells.filter((cell) => cell.treasure).length;
        expect(treasures).toBe(stage.goal);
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
