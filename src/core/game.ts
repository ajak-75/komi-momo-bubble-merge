/**
 * The board, the cannon and the rules of the bubble shooter.
 *
 * Everything here is plain data + pure helpers, so the whole game can be
 * driven from a test with no DOM and no canvas.
 */

import {
  clampAngle,
  pointAtDistance,
  traceShot,
  type BubbleCircle,
  type TraceResult,
} from './aim';
import {
  BOUNCE_POINTS,
  CHARGE_MAX,
  CHARGE_PER_BOMB,
  CHARGE_PER_COMBO,
  CHARGE_PER_DROP,
  CHARGE_PER_POP,
  CLEAR_BONUS,
  DROP_POINTS,
  FEED_EVERY,
  LAUNCH_ZONE,
  POP_BASE,
  POP_EXTRA,
  SHOT_BONUS,
  SHOT_SPEED,
  WAVE_HOLD_ROWS,
  comboMultiplier,
  type LevelConfig,
} from './config';
import {
  BOARD_WIDTH,
  BUBBLE_RADIUS,
  ROW_HEIGHT,
  cellKey,
  cellFromPoint,
  cellX,
  cellY,
  colsInRow,
  inBounds,
  neighbors,
} from './hex';
import { findCluster, findFloating, gridView } from './match';
import { starsFor, type Mission } from './missions';
import { BOMB_RADIUS, inBlast, nextSpecialKind, rainbowColorAt } from './special';
import { TOTAL_STAGES, buildStageBoard, stageSpec, waveCellCount, waveRow, type StageSpec } from './stages';
import type { Rng } from './rng';
import type { Bubble, Cell, ColorId, FallingBubble, Phase, SpecialKind } from './types';

export type GameEvent =
  | { type: 'shoot'; color: ColorId; special: SpecialKind | null }
  | { type: 'wall' }
  | { type: 'pop'; cells: Cell[]; color: ColorId; points: number; combo: number; at: { x: number; y: number } }
  | { type: 'bomb'; cells: Cell[]; points: number; combo: number; at: { x: number; y: number } }
  | { type: 'rainbow'; cells: Cell[]; color: ColorId; points: number; combo: number; at: { x: number; y: number } }
  | { type: 'drop'; count: number; points: number; at: { x: number; y: number } }
  | { type: 'bounce'; points: number; count: number; at: { x: number; y: number } }
  | { type: 'row' }
  | { type: 'miss' }
  | { type: 'special'; kind: SpecialKind }
  | { type: 'item'; kind: SpecialKind }
  | { type: 'treasure'; at: { x: number; y: number } }
  /** A fresh row just slid in from the ceiling (the board was cleared down). */
  | { type: 'wave'; left: number }
  | {
      type: 'clear';
      level: number;
      bonus: number;
      shotBonus: number;
      stars: number;
      final: boolean;
      /** What the mission asked for and how much of it was done. */
      mission: { kind: Mission['kind']; have: number; goal: number } | null;
      shots: number;
      par: number;
    }
  | { type: 'over'; reason: 'line' }
  | { type: 'swap' };

export interface FlyingShot {
  color: ColorId;
  special: SpecialKind | null;
  trace: TraceResult;
  travel: number;
  bouncesPlayed: number;
}

export interface MissionProgress {
  have: number;
  goal: number;
  ratio: number;
  done: boolean;
}

const GRAVITY = 2300;

export class BubbleShooter {
  readonly rng: Rng;
  height = 1560;
  topRow = 0;
  level = 1;
  score = 0;
  phase: Phase = 'ready';
  combo = 0;
  bestCombo = 0;
  /** Most bubbles popped in one shot — drives the "SUPER POP!" call-out. */
  bestShotPop = 0;
  current: ColorId = 'violet';
  next: ColorId = 'pink';
  /** A charged bubble loaded on the muzzle; fires as a bomb or a rainbow. */
  currentSpecial: SpecialKind | null = null;
  nextSpecial: SpecialKind | null = null;
  /** Special gauge, 0 .. CHARGE_MAX. */
  charge = 0;
  angle = 0;
  shots = 0;
  shotsUntilRow = 9;
  cfg: LevelConfig = { level: 1, rows: 3, colors: ['pink', 'mint', 'sky'], dropEvery: 0 };
  /** Rows the ceiling will still slide in above the board this stage. */
  wavesLeft = 0;
  waveTotal = 0;
  /** Rows fed so far, and the bubbles removed since the last feed. */
  wavesFed = 0;
  private clearedSinceWave = 0;
  /** Paid for the shots left under par when the stage was cleared. */
  shotBonus = 0;
  mission: Mission | null = null;
  /** ★ earned when the stage was cleared, 0 until then. */
  stars = 0;
  targetPopped = 0;
  /** Bubbles removed from the board this stage, the `pop` mission counter. */
  popped = 0;
  /** Treasures freed this stage, against a rescue mission's goal. */
  rescued = 0;
  /** Bubbles the stage opened with, for the "empty the board" bar. */
  startCount = 0;
  startScore = 0;
  flying: FlyingShot | null = null;
  falling: FallingBubble[] = [];
  events: GameEvent[] = [];

  private grid = new Map<string, Bubble>();
  private armed = 0;
  /** The stage-clear bonus already paid, kept out of the score-mission count. */
  private clearedBonus = 0;

  constructor(rng: Rng, height = 1560) {
    this.rng = rng;
    this.height = height;
    this.startLevel(1);
  }

  /* ------------------------------------------------------------- geometry */

  get ceilingY(): number {
    return 0;
  }

  get deadlineY(): number {
    return this.height - LAUNCH_ZONE;
  }

  get launcherX(): number {
    return BOARD_WIDTH / 2;
  }

  get launcherY(): number {
    return this.height - 96;
  }

  get nextX(): number {
    return BOARD_WIDTH - 124;
  }

  /**
   * The floor the fallen bubbles bounce on, just above the pedestal.
   *
   * Bubbles knocked off the board are not deleted quietly: they drop, bounce
   * twice and pay a small bonus for each bounce, which is what makes a big drop
   * feel like a jackpot.
   */
  get floorY(): number {
    return this.height - 132;
  }

  /** The stage-table row this board was built from. */
  get spec(): StageSpec {
    return stageSpec(this.level);
  }

  /**
   * How tall the stack may stand before the ceiling waits.
   *
   * A new row is only ever fed while at least three rows of air are left under
   * the lowest bubble, and the feed itself eats one of them. So the ceiling can
   * bring the stack down to two rows above the danger line and never further:
   * the last two rows are always the player's to lose.
   */
  get holdRows(): number {
    return Math.max(6, Math.min(WAVE_HOLD_ROWS, this.rowsAboveLine()));
  }

  /** Rows of air left between the lowest bubble and the danger line. */
  rowsAboveLine(): number {
    let lowest = Number.NEGATIVE_INFINITY;
    for (const b of this.grid.values()) lowest = Math.max(lowest, b.row);
    if (!Number.isFinite(lowest)) return 99;
    const bottom = cellY(lowest, this.topRow, this.ceilingY) + BUBBLE_RADIUS;
    return (this.deadlineY - bottom) / ROW_HEIGHT;
  }

  /** Rows from the ceiling down to the lowest bubble still on the board. */
  boardRows(): number {
    let lowest = Number.NEGATIVE_INFINITY;
    for (const b of this.grid.values()) lowest = Math.max(lowest, b.row);
    if (!Number.isFinite(lowest)) return 0;
    return Math.max(0, lowest - this.topRow + 1);
  }

  /** True on stage 20, the last board of the road. */
  get isFinal(): boolean {
    return this.level >= TOTAL_STAGES;
  }

  setHeight(height: number): void {
    this.height = Math.max(900, height);
  }

  /* ---------------------------------------------------------------- board */

  bubbles(): Bubble[] {
    return [...this.grid.values()];
  }

  bubbleAt(row: number, col: number): Bubble | undefined {
    return this.grid.get(cellKey(row, col));
  }

  get count(): number {
    return this.grid.size;
  }

  centerOf(row: number, col: number): { x: number; y: number } {
    return { x: cellX(row, col), y: cellY(row, this.topRow, this.ceilingY) };
  }

  /** Bubbles still hanging on the board, as circles for the aim tracer. */
  circles(): BubbleCircle[] {
    return this.bubbles().map((b) => ({ ...this.centerOf(b.row, b.col), row: b.row, col: b.col }));
  }

  /* --------------------------------------------------------------- levels */

  startLevel(level: number, opts: { charge?: number } = {}): void {
    this.level = Math.min(TOTAL_STAGES, Math.max(1, Math.floor(level) || 1));
    const spec = this.spec;
    this.cfg = {
      level: this.level,
      rows: spec.pattern.length,
      colors: spec.colors,
      dropEvery: spec.dropEvery,
    };
    this.topRow = 0;
    this.grid.clear();
    this.falling = [];
    this.flying = null;
    this.combo = 0;
    this.shots = 0;
    this.angle = 0;
    this.wavesLeft = spec.waves;
    this.waveTotal = spec.waves;
    this.wavesFed = 0;
    this.clearedSinceWave = 0;
    this.shotBonus = 0;
    this.generate(spec);
    this.setupMission(opts.charge ?? 0);
    this.current = this.pickColor();
    this.next = this.pickColor();
    this.shotsUntilRow = this.cfg.dropEvery;
    this.phase = 'ready';
  }

  nextLevel(bonusCharge = 0): void {
    this.startLevel(this.level + 1, { charge: bonusCharge });
  }

  /**
   * Draws a stage's mission from the board it starts with.
   *
   * `bonusCharge` is the star reward of the stage just cleared: ★★★ starts the
   * next stage with the special gauge 60% full.
   */
  private setupMission(bonusCharge: number): void {
    const cells = this.bubbles();
    const spec = this.spec;
    this.startScore = this.score;
    this.startCount = cells.length;
    this.targetPopped = 0;
    this.popped = 0;
    this.rescued = 0;
    this.stars = 0;
    this.charge = Math.max(0, Math.min(CHARGE_MAX - 1, Math.floor(bonusCharge)));
    this.currentSpecial = null;
    this.nextSpecial = null;
    this.armed = 0;
    this.clearedBonus = 0;
    const kind = spec.mission;
    if (kind === 'target') {
      const color = spec.target ?? spec.colors[0];
      // The goal may not ask for more of a colour than the stage can ever
      // deliver — the starting board plus every row the ceiling will feed.
      const supply = Math.floor((cells.length + waveCellCount(spec)) / spec.colors.length);
      const total = cells.filter((b) => b.color === color).length;
      const ceiling = Math.max(total, supply);
      this.mission = { kind, color, goal: Math.max(1, Math.min(spec.goal, ceiling - 1)), par: spec.par };
    } else if (kind === 'rescue') {
      this.mission = { kind, goal: Math.max(1, spec.goal), par: spec.par };
      if (!cells.some((b) => b.treasure)) this.markTreasure();
    } else {
      // "Empty the board" keeps a two-bubble grace: nobody enjoys hunting the
      // last loner with whatever colour the cannon happens to hold.
      const ceiling = cells.length + waveCellCount(spec) - 8;
      const goal = kind === 'clear' ? Math.max(1, cells.length - 2) : Math.max(1, Math.min(spec.goal, ceiling));
      this.mission = { kind, goal, par: spec.par };
    }
  }

  /** Flags the deepest bubble as the treasure a rescue stage asks for. */
  private markTreasure(): void {
    if (this.bubbles().some((b) => b.treasure)) return;
    const cells = this.bubbles().sort((a, b) => b.row - a.row || a.col - b.col);
    const target = cells[0];
    if (!target) return;
    const bubble = this.grid.get(cellKey(target.row, target.col));
    if (bubble) bubble.treasure = true;
  }

  private generate(spec: StageSpec): void {
    for (const cell of buildStageBoard(spec)) {
      this.grid.set(cellKey(cell.row, cell.col), { ...cell });
    }
  }

  /** Only colours still on the board are handed to the cannon. */
  private pickColor(): ColorId {
    const alive = new Set<ColorId>();
    for (const b of this.grid.values()) alive.add(b.color);
    if (alive.size === 0) return this.rng.pick(this.cfg.colors);
    return this.rng.pick([...alive]);
  }

  /**
   * Loads a hand-made board (tests, and hand-designed stages).
   *
   * A loaded board carries no mission unless one is passed, so a test can
   * isolate a single rule from the stage goals.
   */
  loadBoard(
    cells: Array<{ row: number; col: number; color: ColorId; treasure?: boolean }>,
    opts: {
      topRow?: number;
      current?: ColorId;
      next?: ColorId;
      dropEvery?: number;
      mission?: Mission | null;
      charge?: number;
    } = {},
  ): void {
    this.grid.clear();
    for (const c of cells) this.grid.set(cellKey(c.row, c.col), { ...c });
    this.topRow = opts.topRow ?? 0;
    this.current = opts.current ?? cells[0]?.color ?? 'violet';
    this.next = opts.next ?? this.current;
    this.shotsUntilRow = opts.dropEvery ?? this.cfg.dropEvery;
    this.phase = this.grid.size === 0 ? 'cleared' : 'ready';
    this.flying = null;
    this.falling = [];
    this.combo = 0;
    this.events = [];
    this.shots = 0;
    this.mission = opts.mission ?? null;
    this.stars = 0;
    this.charge = opts.charge ?? 0;
    this.currentSpecial = null;
    this.nextSpecial = null;
    this.armed = 0;
    this.targetPopped = 0;
    this.popped = 0;
    this.rescued = 0;
    this.startCount = this.grid.size;
    this.startScore = this.score;
    this.clearedBonus = 0;
    this.wavesLeft = 0;
    this.waveTotal = 0;
    this.wavesFed = 0;
    this.clearedSinceWave = 0;
    this.shotBonus = 0;
    if (this.mission?.kind === 'rescue') this.markTreasure();
  }

  /* ---------------------------------------------------------------- aim */

  setAngle(angle: number): void {
    this.angle = clampAngle(angle);
  }

  /** Traced path (and the cell it would land in) for the dotted guide. */
  aim(): { trace: TraceResult; cell: Cell | null } {
    const trace = traceShot({
      from: { x: this.launcherX, y: this.launcherY },
      angle: this.angle,
      ceilingY: this.ceilingY,
      bubbles: this.circles(),
    });
    return { trace, cell: this.landingCell(trace) };
  }

  /** Where a bomb would go off, for the blast preview on the guide. */
  get blastRadius(): number {
    return BOMB_RADIUS;
  }

  /* ---------------------------------------------------------------- fire */

  fire(): void {
    if (this.phase !== 'ready') return;
    const { trace } = this.aim();
    const color = this.current;
    const special = this.currentSpecial;
    this.flying = { color, special, trace, travel: 0, bouncesPlayed: 0 };
    this.current = this.next;
    this.currentSpecial = this.nextSpecial;
    this.nextSpecial = null;
    this.next = this.pickColor();
    this.shots += 1;
    this.phase = 'flying';
    this.events.push({ type: 'shoot', color, special });
  }

  swap(): void {
    if (this.phase !== 'ready') return;
    const color = this.current;
    const special = this.currentSpecial;
    this.current = this.next;
    this.currentSpecial = this.nextSpecial;
    this.next = color;
    this.nextSpecial = special;
    this.events.push({ type: 'swap' });
  }

  /**
   * Loads a charged bubble the player owns into the cannon.
   *
   * The item buttons beside the launcher call this; the caller has already taken
   * the bubble out of the save. Only a ready cannon with nothing charged can
   * take one, so a bubble is never silently swallowed.
   */
  loadItem(kind: SpecialKind): boolean {
    if (this.phase !== 'ready' || this.currentSpecial) return false;
    this.currentSpecial = kind;
    this.events.push({ type: 'item', kind });
    return true;
  }

  /* -------------------------------------------------------------- update */

  update(dt: number): void {
    const step = Math.min(0.05, Math.max(0, dt));
    const floor = this.floorY;
    let bounced = 0;
    let bounceAt: { x: number; y: number } | null = null;
    for (const f of this.falling) {
      f.vy += GRAVITY * step;
      f.x += f.vx * step;
      f.y += f.vy * step;
      f.rot += f.spin * step;
      f.life -= step;
      if (f.vy > 0 && f.y + BUBBLE_RADIUS >= floor) {
        f.y = floor - BUBBLE_RADIUS;
        if (f.bounces < 2) {
          f.bounces += 1;
          f.vy = -Math.abs(f.vy) * 0.62;
          f.vx *= 0.9;
          f.spin *= 0.8;
          bounced += 1;
          bounceAt = { x: f.x, y: floor };
        } else {
          f.vy = 0;
          f.vx *= 0.5;
          f.life = Math.min(f.life, 0.35);
        }
      }
    }
    if (bounced > 0 && bounceAt) {
      const points = BOUNCE_POINTS * bounced;
      this.score += points;
      this.events.push({ type: 'bounce', points, count: bounced, at: bounceAt });
    }
    this.falling = this.falling.filter((f) => f.life > 0 && f.y < this.height + 160);
    if (this.falling.length > 90) this.falling = this.falling.slice(-90);

    const shot = this.flying;
    if (!shot) return;
    shot.travel += SHOT_SPEED * step;
    while (shot.bouncesPlayed < shot.trace.bounceLengths.length && shot.travel >= shot.trace.bounceLengths[shot.bouncesPlayed]) {
      shot.bouncesPlayed += 1;
      this.events.push({ type: 'wall' });
    }
    if (shot.travel >= shot.trace.length) this.land(shot);
  }

  position(): { x: number; y: number } | null {
    if (!this.flying) return null;
    return pointAtDistance(this.flying.trace.points, this.flying.travel);
  }

  /** The nearest empty cell a shot at `trace` would settle into. */
  landingCell(trace: TraceResult): Cell | null {
    const free = (row: number, col: number) => inBounds(row, col) && !this.grid.has(cellKey(row, col));
    const point = trace.hit;
    const candidates: Cell[] = [];

    if (trace.hitBubble) {
      for (const [row, col] of neighbors(trace.hitBubble.row, trace.hitBubble.col)) {
        if (row >= this.topRow && free(row, col)) candidates.push({ row, col });
      }
    }
    if (trace.ceiling && trace.hitBubble === null) {
      const snapped = cellFromPoint(trace.hit.x, trace.hit.y, this.topRow, this.ceilingY);
      for (const col of [snapped.col, snapped.col - 1, snapped.col + 1]) {
        if (col >= 0 && col < colsInRow(this.topRow) && free(this.topRow, col)) {
          candidates.push({ row: this.topRow, col });
        }
      }
    }
    if (candidates.length === 0) return null;

    let best = candidates[0];
    let bestDist = Number.POSITIVE_INFINITY;
    for (const c of candidates) {
      if (c.row < this.topRow) continue;
      const center = this.centerOf(c.row, c.col);
      const d = Math.hypot(center.x - point.x, center.y - point.y);
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    return best;
  }

  private fallbackCell(trace: TraceResult): Cell | null {
    const point = trace.hit;
    let best: Cell | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let row = this.topRow; row <= this.topRow + 40; row++) {
      for (let col = 0; col < colsInRow(row); col++) {
        if (this.grid.has(cellKey(row, col))) continue;
        const center = this.centerOf(row, col);
        const d = Math.hypot(center.x - point.x, center.y - point.y);
        if (d < bestDist) {
          bestDist = d;
          best = { row, col };
        }
      }
    }
    return best;
  }

  /* --------------------------------------------------------------- shots */

  private land(shot: FlyingShot): void {
    this.flying = null;
    this.phase = 'ready';

    if (shot.special === 'bomb') {
      this.blast(shot.trace);
      this.resolveShotEnd();
      return;
    }

    const cell = this.landingCell(shot.trace) ?? this.fallbackCell(shot.trace);
    if (!cell || cell.row < this.topRow) {
      this.combo = 0;
      this.events.push({ type: 'miss' });
      this.resolveShotEnd();
      return;
    }

    if (shot.special === 'rainbow') this.rainbow(cell);
    else this.placeAndMatch(cell, shot.color);

    this.resolveShotEnd();
  }

  private placeAndMatch(cell: Cell, color: ColorId): void {
    this.grid.set(cellKey(cell.row, cell.col), { row: cell.row, col: cell.col, color });
    const cluster = findCluster(gridView(this.grid.values()), cell);
    if (cluster.length >= 3) this.popCluster(cluster, color);
    else {
      this.combo = 0;
      this.events.push({ type: 'miss' });
    }
  }

  /** Bomb: everything within the blast radius of the impact point goes. */
  private blast(trace: TraceResult): void {
    const targets = inBlast(this.bubbles(), trace.hit, (row, col) => this.centerOf(row, col), BOMB_RADIUS);
    if (targets.length === 0) {
      this.combo = 0;
      this.events.push({ type: 'miss' });
      return;
    }
    const removed = this.removeCells(targets, { fly: true });
    const mult = this.raiseCombo();
    const points = Math.round(
      (POP_BASE * removed.length + POP_EXTRA * Math.max(0, removed.length - 3)) * mult,
    );
    this.score += points;
    this.events.push({ type: 'bomb', cells: targets, points, combo: this.combo, at: trace.hit });
    this.addCharge(CHARGE_PER_BOMB * removed.length);
    this.dropFloating(mult);
  }

  /** Rainbow: joins the colour it touches and clears that whole group. */
  private rainbow(cell: Cell): void {
    const color = rainbowColorAt(gridView(this.grid.values()), cell);
    if (!color) {
      this.placeAndMatch(cell, this.pickColor());
      return;
    }
    let seed: Cell | null = null;
    for (const [row, col] of neighbors(cell.row, cell.col)) {
      if (this.grid.get(cellKey(row, col))?.color === color) {
        seed = { row, col };
        break;
      }
    }
    if (!seed) {
      this.placeAndMatch(cell, color);
      return;
    }
    const cluster = findCluster(gridView(this.grid.values()), seed);
    const at = this.centerOf(seed.row, seed.col);
    const removed = this.removeCells(cluster, { fly: true });
    const mult = this.raiseCombo();
    const points = Math.round(
      (POP_BASE * removed.length + POP_EXTRA * Math.max(0, removed.length - 3)) * mult,
    );
    this.score += points;
    this.events.push({ type: 'rainbow', cells: cluster, color, points, combo: this.combo, at });
    this.addCharge(CHARGE_PER_POP * removed.length);
    this.dropFloating(mult);
  }

  private raiseCombo(): number {
    this.combo += 1;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    return comboMultiplier(this.combo);
  }

  private popCluster(cluster: Cell[], color: ColorId): void {
    const center = this.centerOf(cluster[0].row, cluster[0].col);
    const removed = this.removeCells(cluster);
    const mult = this.raiseCombo();
    const points = Math.round(
      (POP_BASE * removed.length + POP_EXTRA * Math.max(0, removed.length - 3)) * mult,
    );
    this.score += points;
    this.bestShotPop = Math.max(this.bestShotPop, removed.length);
    this.events.push({ type: 'pop', cells: cluster, color, points, combo: this.combo, at: center });
    this.addCharge(CHARGE_PER_POP * removed.length + (this.combo >= 2 ? CHARGE_PER_COMBO : 0));
    this.dropFloating(mult);
  }

  /** Takes bubbles off the board, counting them against the mission. */
  private removeCells(cells: readonly Cell[], opts: { fly?: boolean } = {}): Bubble[] {
    const removed: Bubble[] = [];
    for (const c of cells) {
      const key = cellKey(c.row, c.col);
      const bubble = this.grid.get(key);
      if (!bubble) continue;
      this.grid.delete(key);
      removed.push(bubble);
      this.popped += 1;
      this.clearedSinceWave += 1;
      if (bubble.treasure) {
        bubble.treasure = false;
        this.rescued += 1;
        this.events.push({ type: 'treasure', at: this.centerOf(c.row, c.col) });
      }
      if (this.mission?.kind === 'target' && bubble.color === this.mission.color) {
        this.targetPopped += 1;
      }
      if (opts.fly) this.launchFalling(bubble);
    }
    return removed;
  }

  private launchFalling(bubble: Bubble): void {
    const p = this.centerOf(bubble.row, bubble.col);
    this.falling.push({
      color: bubble.color,
      x: p.x,
      y: p.y,
      vx: (this.rng.next() - 0.5) * 150,
      vy: -120 - this.rng.next() * 90,
      rot: 0,
      spin: (this.rng.next() - 0.5) * 6,
      life: 2.4,
      bounces: 0,
    });
  }

  private dropFloating(mult: number): void {
    const floating = findFloating(gridView(this.grid.values()), this.topRow);
    if (floating.length === 0) return;
    const first = this.centerOf(floating[0].row, floating[0].col);
    const removed = this.removeCells(floating, { fly: true });
    const dropPoints = Math.round(DROP_POINTS * removed.length * mult);
    this.score += dropPoints;
    this.events.push({ type: 'drop', count: removed.length, points: dropPoints, at: first });
    this.addCharge(CHARGE_PER_DROP * removed.length);
  }

  /** Fills the special gauge; a full gauge arms the loaded bubble. */
  private addCharge(amount: number): void {
    if (this.currentSpecial || this.nextSpecial || amount <= 0) return;
    this.charge = Math.min(CHARGE_MAX, this.charge + amount);
    if (this.charge < CHARGE_MAX) return;
    this.charge = 0;
    const kind = nextSpecialKind(this.armed);
    this.armed += 1;
    this.currentSpecial = kind;
    this.events.push({ type: 'special', kind });
  }

  /* --------------------------------------------------------------- rules */

  private resolveShotEnd(): void {
    this.shotsUntilRow -= 1;

    if (this.missionDone) {
      this.clearStage();
      return;
    }

    // A cut that takes the whole board still has waves coming: the ceiling
    // refills instead of pretending the stage is over.
    if (this.grid.size === 0 && this.wavesLeft > 0) {
      this.feedWave();
      this.checkDeadline();
      return;
    }
    if (this.grid.size === 0) {
      this.clearStage();
      return;
    }

    // The forced-row timer (stage 4 and on) adds pace, not a cheap loss: it
    // only slides a row while the stack still has three rows of air above the
    // danger line — the same guard the wave feed uses — so the timer can never
    // bury the player by itself. An overdue timer waits at zero and drops the
    // moment a pop makes room. At most one fresh row arrives per shot.
    let dropped = false;
    if (this.cfg.dropEvery > 0 && this.shotsUntilRow <= 0 && this.rowsAboveLine() >= 3) {
      this.dropRow();
      dropped = true;
    }
    if (!dropped) this.maybeFeedWave();
    this.checkDeadline();
  }

  /** Ends the stage: clear bonus, shot bonus, stars and the reason it ended. */
  private clearStage(): void {
    const bonus = CLEAR_BONUS * this.level;
    const par = this.mission?.par ?? 6;
    const used = Math.max(1, this.shots);
    this.shotBonus = Math.max(0, par - used) * SHOT_BONUS;
    this.score += bonus + this.shotBonus;
    this.clearedBonus = bonus + this.shotBonus;
    this.stars = starsFor(used, par);
    this.phase = 'cleared';
    const progress = this.missionProgress();
    this.events.push({
      type: 'clear',
      level: this.level,
      bonus,
      shotBonus: this.shotBonus,
      stars: this.stars,
      final: this.isFinal,
      mission: this.mission
        ? { kind: this.mission.kind, have: Math.min(progress.have, progress.goal), goal: progress.goal }
        : null,
      shots: used,
      par,
    });
  }

  /**
   * Feeds one row from the ceiling once the player has cleared a little of the
   * board — the treadmill that turns one static board into a long round.
   *
   * Two guards keep it on the player's side: a row only arrives after `FEED_EVERY`
   * bubbles have actually been removed (so a stalled board is never buried), and
   * only while three rows of air are left above the danger line (so the ceiling
   * can never squeeze the stack onto the line by itself).
   */
  private maybeFeedWave(): void {
    if (this.wavesLeft <= 0) return;
    if (this.clearedSinceWave < FEED_EVERY) return;
    if (this.rowsAboveLine() < 3) return;
    this.feedWave();
  }

  /** Slides one planned row in above the board (the ceiling scrolling down). */
  feedWave(): boolean {
    if (this.wavesLeft <= 0) return false;
    const row = this.topRow - 1;
    this.topRow = row;
    const cols = colsInRow(row);
    const plan = waveRow(this.spec, this.wavesFed, cols);
    this.wavesFed += 1;
    this.wavesLeft -= 1;
    this.clearedSinceWave = 0;
    for (let col = 0; col < cols; col++) {
      const treasure = plan.treasureCol === col;
      this.grid.set(cellKey(row, col), {
        row,
        col,
        color: plan.colors[col] ?? this.cfg.colors[0],
        treasure: treasure || undefined,
      });
    }
    this.repairWave(row, cols);
    this.events.push({ type: 'wave', left: this.wavesLeft });
    return true;
  }

  /**
   * A fed row must not land as a ready-made triple: a wave is a fresh puzzle,
   * not a free pop. Every cell of the row takes the palette colour that leaves
   * the smallest cluster around it, and a cell that cannot avoid a three simply
   * leaves a gap in the ceiling row — the row below is anchored by the rest.
   */
  private repairWave(row: number, cols: number): void {
    const palette = this.cfg.colors;
    for (let col = 0; col < cols; col++) {
      const bubble = this.grid.get(cellKey(row, col));
      if (!bubble) continue;
      const keep = bubble.color;
      let bestColor = keep;
      let bestSize = findCluster(gridView(this.grid.values()), { row, col }).length;
      if (bestSize < 3) continue;
      for (const color of palette) {
        if (color === keep) continue;
        bubble.color = color;
        const size = findCluster(gridView(this.grid.values()), { row, col }).length;
        if (size < bestSize) {
          bestSize = size;
          bestColor = color;
        }
      }
      if (bestSize < 3) {
        bubble.color = bestColor;
        continue;
      }
      // No colour fits: the bubble stays out of this wave instead.
      this.grid.delete(cellKey(row, col));
    }
  }

  dropRow(): void {
    this.topRow -= 1;
    for (let col = 0; col < colsInRow(this.topRow); col++) {
      this.grid.set(cellKey(this.topRow, col), {
        row: this.topRow,
        col,
        color: this.rng.pick(this.cfg.colors),
      });
    }
    this.shotsUntilRow = this.cfg.dropEvery;
    this.events.push({ type: 'row' });
  }

  /** True when any bubble hangs past the danger line. */
  overLine(): boolean {
    for (const b of this.grid.values()) {
      if (this.centerOf(b.row, b.col).y + BUBBLE_RADIUS > this.deadlineY) return true;
    }
    return false;
  }

  /** How close the lowest bubble is to the line, 0 (safe) .. 1 (touching). */
  pressure(): number {
    let lowest = -Infinity;
    for (const b of this.grid.values()) lowest = Math.max(lowest, this.centerOf(b.row, b.col).y);
    if (!Number.isFinite(lowest)) return 0;
    const line = this.deadlineY - BUBBLE_RADIUS;
    const start = line - 260;
    return Math.max(0, Math.min(1, (lowest - start) / (line - start)));
  }

  private checkDeadline(): void {
    if (this.grid.size === 0) return;
    if (this.overLine()) {
      this.phase = 'over';
      this.events.push({ type: 'over', reason: 'line' });
    }
  }

  /* ------------------------------------------------------------- mission */

  get missionDone(): boolean {
    const m = this.mission;
    if (!m) return false;
    switch (m.kind) {
      case 'target':
        return this.targetPopped >= m.goal;
      case 'pop':
        return this.popped >= m.goal;
      case 'rescue':
        return this.rescued >= m.goal;
      case 'clear':
        return this.startCount - this.grid.size >= m.goal;
    }
  }

  /** Points earned inside this stage, without the stage-clear bonus. */
  get stageScore(): number {
    return this.score - this.startScore - this.clearedBonus;
  }

  /** Numbers for the mission bar: progress so far, goal, and the fill ratio. */
  missionProgress(): MissionProgress {
    const m = this.mission;
    if (!m) return { have: 0, goal: 0, ratio: 1, done: false };
    let have = 0;
    if (m.kind === 'target') have = this.targetPopped;
    else if (m.kind === 'pop') have = this.popped;
    else if (m.kind === 'rescue') have = this.rescued;
    else have = Math.max(0, this.startCount - this.grid.size);
    const ratio = m.goal <= 0 ? 1 : Math.max(0, Math.min(1, have / m.goal));
    return { have, goal: m.goal, ratio, done: this.missionDone };
  }

  /** The gauge as a 0..1 ratio for the ring drawn round the cannon. */
  get chargeRatio(): number {
    if (this.currentSpecial) return 1;
    return Math.max(0, Math.min(1, this.charge / CHARGE_MAX));
  }

  takeEvents(): GameEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }
}
