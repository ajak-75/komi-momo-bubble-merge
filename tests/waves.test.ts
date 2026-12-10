import { describe, expect, it } from 'vitest';
import { BubbleShooter } from '../src/core/game';
import { createRng } from '../src/core/rng';
import { MIN_VIEW_HEIGHT } from '../src/core/config';
import { stageSpec } from '../src/core/stages';
import { findCluster, gridView } from '../src/core/match';
import { cellKey } from '../src/core/hex';

function newGame(seed = 11, height = MIN_VIEW_HEIGHT): BubbleShooter {
  const game = new BubbleShooter(createRng(seed), height);
  game.takeEvents();
  return game;
}

/** Plays one shot to the end; returns true when the board is still playable. */
function shoot(game: BubbleShooter, angle: number): void {
  if (game.phase !== 'ready') return;
  game.setAngle(angle);
  game.fire();
  for (let i = 0; i < 900; i++) {
    if ((game.phase as string) !== 'flying') break;
    game.update(1 / 120);
  }
  game.takeEvents();
}

/** The engine's own bot, small enough for a test: sweeps the aim for a pop. */
function sweep(game: BubbleShooter): void {
  let best = 0;
  let bestScore = -1;
  for (let a = -1.2; a <= 1.21; a += 0.08) {
    game.setAngle(a);
    const { cell } = game.aim();
    if (!cell) continue;
    const view = gridView([...game.bubbles(), { row: cell.row, col: cell.col, color: game.current }]);
    const size = findCluster(view, cell).length;
    if (size > bestScore) {
      bestScore = size;
      best = a;
    }
  }
  shoot(game, best);
}

describe('ceiling waves', () => {
  it('opens with the whole wave supply still waiting', () => {
    const game = newGame();
    for (let n = 1; n <= 3; n++) {
      game.startLevel(n);
      const spec = stageSpec(n);
      expect(game.waveTotal).toBe(spec.waves);
      expect(game.wavesLeft).toBe(spec.waves);
      expect(game.wavesFed).toBe(0);
    }
  });

  it('does not feed a row until the player has cleared some of the board', () => {
    const game = newGame();
    game.startLevel(1);
    expect(game.wavesFed).toBe(0);
    // Aim wide at the wall: the first shots may not pop anything, and a shot
    // that pops nothing must never be answered with a new row.
    for (let i = 0; i < 4; i++) {
      const before = game.wavesFed;
      const popped = game.popped;
      shoot(game, i % 2 === 0 ? -1.2 : 1.2);
      if (game.popped === popped) expect(game.wavesFed).toBe(before);
    }
  });

  it('feeds a row once the board has been dug, and the row is a fresh puzzle', () => {
    const game = newGame();
    game.startLevel(2);
    const rows0 = game.boardRows();
    let fedAt = -1;
    for (let i = 0; i < 12 && fedAt < 0; i++) {
      sweep(game);
      if (game.wavesFed > 0) fedAt = i;
    }
    expect(fedAt).toBeGreaterThanOrEqual(0);
    // The board is at most one row taller than it opened: a feed slides a row
    // in, it does not stack rows up.
    expect(game.boardRows()).toBeLessThanOrEqual(rows0 + 1);
    // And the new row never arrives as a ready-made triple.
    const view = gridView(game.bubbles());
    const seen = new Set<string>();
    for (const bubble of game.bubbles()) {
      const key = cellKey(bubble.row, bubble.col);
      if (seen.has(key)) continue;
      const cluster = findCluster(view, bubble);
      for (const member of cluster) seen.add(cellKey(member.row, member.col));
      expect(cluster.length).toBeLessThanOrEqual(2);
    }
  });

  it('never feeds while the stack is close to the danger line', () => {
    const game = newGame();
    // Twelve rows of bubbles: on the shortest field that is inside the danger
    // line, exactly the situation the ceiling must not make worse.
    const cells: Array<{ row: number; col: number; color: 'red' | 'mint' | 'sky' }> = [];
    for (let row = 0; row < 12; row++) {
      const cols = row % 2 === 0 ? 8 : 7;
      for (let col = 0; col < cols; col++) {
        cells.push({ row, col, color: (['red', 'mint', 'sky'] as const)[(col + row) % 3] });
      }
    }
    game.loadBoard(cells, { current: 'red', dropEvery: 0 });
    game.wavesLeft = 6;
    game.waveTotal = 6;
    expect(game.rowsAboveLine()).toBeLessThan(3);
    for (let i = 0; i < 6; i++) {
      shoot(game, 0.1 * (i % 3));
      expect(game.wavesFed).toBe(0);
    }
  });

  it('keeps a long stage alive for many shots without ever burying the player', () => {
    const game = newGame(29);
    game.startLevel(2);
    let fed = 0;
    for (let i = 0; i < 70 && game.phase === 'ready'; i++) {
      sweep(game);
      fed = game.wavesFed;
      expect(game.phase).not.toBe('over');
      // Whatever the ceiling did, the stack keeps its air: at least two rows
      // above the danger line at all times.
      expect(game.rowsAboveLine()).toBeGreaterThan(1.5);
    }
    expect(fed).toBeGreaterThan(2);
    // It either ran the whole seventy shots or cleared the mission on its own;
    // what it must never do is lose the board to the ceiling.
    expect(['ready', 'cleared']).toContain(game.phase);
  });

  it('stops feeding when the supply runs out', () => {
    const game = newGame(5);
    game.startLevel(1);
    game.wavesLeft = 1;
    game.waveTotal = 1;
    for (let i = 0; i < 20; i++) sweep(game);
    expect(game.wavesFed).toBeLessThanOrEqual(1);
    expect(game.wavesLeft).toBe(0);
  });
});
