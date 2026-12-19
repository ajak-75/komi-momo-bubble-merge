import { describe, expect, it } from 'vitest';
import { BubbleShooter } from '../src/core/game';
import { createRng } from '../src/core/rng';
import { findCluster, findFloating, gridView, type GridView } from '../src/core/match';
import { cellKey, neighbors } from '../src/core/hex';
import { BOMB_RADIUS } from '../src/core/special';
import { STAGES } from '../src/core/stages';
import { MIN_VIEW_HEIGHT } from '../src/core/config';
import { starsFor } from '../src/core/missions';

/**
 * The shortest world the field ever shows (see `fitView`): a phone gives a
 * taller world, a short laptop window is letterboxed down to exactly this, so a
 * stage that survives here survives everywhere.
 */
const TIGHTEST_FIELD = MIN_VIEW_HEIGHT;
/** A tall phone-shaped field, the other end of the range. */
const TALL_FIELD = 1560;

/**
 * A plain, greedy player.
 *
 * Not a solver: for each shot it looks along a fan of angles, keeps the one that
 * pops the most (and drops the most, and frees the treasure), fires, and repeats.
 * It is the stand-in for "someone playing reasonably", so the balance check is
 * whether this player clears every stage — and how many shots it takes — not
 * whether a perfect run is possible.
 */
function bestAngle(game: BubbleShooter): void {
  const treasures = new Set(
    game
      .bubbles()
      .filter((b) => b.treasure)
      .map((b) => cellKey(b.row, b.col)),
  );
  const mission = game.mission;
  let best = 0;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (let angle = -1.32; angle <= 1.321; angle += 0.035) {
    game.setAngle(angle);
    const { trace, cell } = game.aim();
    let score = -1;
    if (game.currentSpecial === 'bomb') {
      let count = 0;
      for (const b of game.bubbles()) {
        const c = game.centerOf(b.row, b.col);
        if (Math.hypot(c.x - trace.hit.x, c.y - trace.hit.y) <= BOMB_RADIUS) count += 1;
      }
      score = count * 50;
    } else if (cell) {
      const view = gridView([...game.bubbles(), { row: cell.row, col: cell.col, color: game.current }]);
      const cluster = findCluster(view, cell);
      if (cluster.length >= 3) {
        const gone = new Set(cluster.map((c) => cellKey(c.row, c.col)));
        const rest: GridView = gridView(
          game.bubbles().filter((b) => !gone.has(cellKey(b.row, b.col))),
        );
        const floating = findFloating(rest, game.topRow);
        score = 100 + cluster.length * 20 + floating.length * 60;
        if (cluster.some((c) => treasures.has(cellKey(c.row, c.col)))) score += 900;
        if (floating.some((c) => treasures.has(cellKey(c.row, c.col)))) score += 900;
      } else {
        let same = 0;
        for (const [row, col] of neighbors(cell.row, cell.col)) {
          if (game.bubbleAt(row, col)?.color === game.current) same += 1;
        }
        score = same * 8 - cell.row * 0.4;
      }
      if (mission?.kind === 'target' && game.current === mission.color) score *= 1.2;
      if (mission?.kind === 'pop' || mission?.kind === 'clear') score += cluster.length;
    }
    if (score > bestScore) {
      bestScore = score;
      best = angle;
    }
  }
  game.setAngle(best);
}

function playStage(stage: number, maxShots: number, height: number) {
  const game = new BubbleShooter(createRng(7000 + stage), height);
  game.startLevel(stage);
  game.takeEvents();
  let fed = 0;
  while (game.phase === 'ready' && game.shots < maxShots) {
    bestAngle(game);
    game.fire();
    game.takeEvents();
    for (let i = 0; i < 900; i++) {
      if ((game.phase as string) !== 'flying') break;
      game.update(1 / 120);
    }
    game.takeEvents();
    fed = game.wavesFed;
  }
  return { cleared: game.phase === 'cleared', over: game.phase === 'over', shots: game.shots, left: game.count, fed, stars: game.stars };
}

describe('stage balance', () => {
  it('lets a reasonable player clear every stage on the tightest field and a tall one', () => {
    const report: string[] = [];
    for (const stage of STAGES) {
      const tight = playStage(stage.n, 160, TIGHTEST_FIELD);
      const tall = playStage(stage.n, 160, TALL_FIELD);
      report.push(
        `${String(stage.n).padStart(2, ' ')} ${stage.mission.padEnd(6, ' ')} par=${stage.par} tight=${tight.shots}${tight.cleared ? '' : '!'} tall=${tall.shots}${tall.cleared ? '' : '!'} fed=${tight.fed} left=${tight.left} stars=${tight.stars}`,
      );
      expect(
        tight.cleared,
        `stage ${stage.n} (${stage.name.ko}) was not cleared on the tight field: ${JSON.stringify(tight)}`,
      ).toBe(true);
      expect(
        tall.cleared,
        `stage ${stage.n} (${stage.name.ko}) was not cleared on the tall field: ${JSON.stringify(tall)}`,
      ).toBe(true);
      // A `par` the player can reach with a sensible run, not a fantasy: the
      // greedy player above is the stand-in for "playing reasonably".
      expect(
        tight.shots,
        `stage ${stage.n} took ${tight.shots} shots against par ${stage.par}`,
      ).toBeLessThanOrEqual(stage.par + 2);
      // Stage 1~3 are the snappy hook (a quick win, no timer), the road then
      // climbs to a couple of minutes of shooting by the last act.
      if (stage.n <= 3) {
        expect(tight.shots, `stage ${stage.n} opener is sluggish`).toBeLessThanOrEqual(24);
        expect(tight.shots, `stage ${stage.n} opener is a one-tap demo`).toBeGreaterThanOrEqual(5);
      } else if (stage.n <= 8) {
        // Stages 4~8 are still brisk (a 20~60 second stage) but the timer is on.
        expect(tight.shots, `stage ${stage.n} is still a short round`).toBeGreaterThanOrEqual(12);
        expect(tight.shots, `stage ${stage.n} runs too long`).toBeLessThanOrEqual(140);
        expect(tight.fed, `stage ${stage.n} never saw a wave`).toBeGreaterThan(0);
      } else {
        expect(tight.shots, `stage ${stage.n} is still a short round`).toBeGreaterThanOrEqual(24);
        expect(tight.shots, `stage ${stage.n} runs too long`).toBeLessThanOrEqual(140);
        // From stage 4 the wave supply is what carries the round.
        expect(tight.fed, `stage ${stage.n} never saw a wave`).toBeGreaterThan(0);
      }
      expect(starsFor(tight.shots, stage.par)).toBeGreaterThanOrEqual(1);
    }
    // eslint-disable-next-line no-console
    console.log(report.join('\n'));
  });

  it('makes the opening snappy and climbs in length along the road', () => {
    const first = playStage(1, 160, TIGHTEST_FIELD);
    const last = playStage(20, 160, TIGHTEST_FIELD);
    expect(first.cleared).toBe(true);
    expect(last.cleared).toBe(true);
    expect(first.shots).toBeLessThanOrEqual(20);
    expect(last.shots).toBeGreaterThan(first.shots * 2);
  });

  it('never lets a stage be lost without the player firing a shot', () => {
    for (const stage of STAGES) {
      const game = new BubbleShooter(createRng(7000 + stage.n), TIGHTEST_FIELD);
      game.startLevel(stage.n);
      expect(game.phase, `stage ${stage.n} opens ready`).toBe('ready');
      expect(game.overLine(), `stage ${stage.n} opens above the line`).toBe(false);
      expect(game.pressure(), `stage ${stage.n} pressure`).toBeLessThan(0.5);
    }
  });
});
