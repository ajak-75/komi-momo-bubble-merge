/**
 * Canvas renderer.
 *
 * The board is drawn in "world units": 720 wide, however tall the device
 * leaves room for. That keeps one coordinate system for the game logic, the
 * aim maths and the tests, and the renderer only has to apply one scale.
 */

import { BUBBLE_RADIUS, BUBBLE_DIAMETER, BOARD_WIDTH, cellX, cellY } from './core/hex';
import { CHARS, COLORS, MIN_VIEW_HEIGHT, type CharId } from './core/config';
import { fitView } from './core/view';
import type { BubbleShooter } from './core/game';
import type { ColorId, Lang, Point, SpecialKind } from './core/types';
import { t } from './i18n';
import { LUXE } from './luxe';
import { drawBombOrb, drawRainbowOrb } from './specialArt';
import { CanvasUi, HUD_H, clamp01, easeInOutCubic, easeOutBack, easeOutCubic, type UiState } from './ui';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  color: string;
  ring: boolean;
  /** A star, a heart or a speed streak instead of a round spark. */
  shape?: 'star' | 'heart' | 'streak';
  spin: number;
  rot: number;
  /** Hearts and sparkles drift up instead of falling. */
  lift?: number;
  /** Length of a motion-blur streak, in world units. */
  len?: number;
}

interface Popup {
  x: number;
  y: number;
  life: number;
  max: number;
  text: string;
  color: string;
  size: number;
}

/** The big arcade call-out in the middle of the field (COMBO · GREAT! · FEVER!). */
interface Banner {
  text: string;
  color: string;
  size: number;
  life: number;
  max: number;
}

export class Renderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private scale = 1;
  /** Left edge of the world inside the canvas, in device pixels. */
  private offsetX = 0;
  private worldH = 1560;
  private sprites = new Map<ColorId, HTMLImageElement>();
  private particles: Particle[] = [];
  private popups: Popup[] = [];
  private banners: Banner[] = [];
  private shakeAmt = 0;
  private motes: Array<{ x: number; y: number; r: number; phase: number; speed: number; drift: number; alpha: number }> = [];
  private moteSprite: HTMLCanvasElement | null = null;
  private time = 0;
  private flash = 0;
  private swapPulse = 0;
  /** The player is dragging to aim — the mascots blink and look along the line. */
  private aiming = false;
  /** Seconds of celebration left; a big pop makes the mascots jump. */
  private joy = 0;
  /** The last mood a call-out asked for, kept across a celebration's tail. */
  private joyPower = 1;
  /** Last time a heart was sent up, so they pop out in a little rhythm. */
  private lastHeart = 0;

  /* ---- canvas UI + game-feel state ---- */
  /** The whole visible UI (HUD, buttons, menus) is painted into this canvas. */
  readonly ui = new CanvasUi();
  private chars = new Map<CharId, HTMLImageElement>();
  /** Top band reserved for the canvas HUD (world units, incl. the safe area). */
  private hud = HUD_H;
  private safeTop = 0;
  /** Cannon recoil: kicked back along the barrel on every shot, springs home. */
  private recoil = 0;
  private recoilVel = 0;
  /** Muzzle flash ring, 1 → 0. */
  private muzzleFlash = 0;
  /** Bubble swap arc: the two bubbles trade places over ~0.2s. */
  private swapAnim: {
    t: number;
    from: { current: ColorId; next: ColorId; currentSpecial: SpecialKind | null; nextSpecial: SpecialKind | null };
  } | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('canvas 2d context unavailable');
    this.ctx = ctx;
    this.makeMotes();
    this.makeMoteSprite();
  }

  get worldHeight(): number {
    return this.worldH;
  }

  /** Preloads the six bubble sprites and the ten character portraits. */
  async load(): Promise<void> {
    const entries = Object.values(COLORS);
    const charEntries = Object.entries(CHARS) as Array<[CharId, string]>;
    await Promise.all([
      ...entries.map(
        (color) =>
          new Promise<void>((resolve) => {
            const img = new Image();
            img.decoding = 'async';
            img.onload = () => resolve();
            img.onerror = () => resolve();
            img.src = color.sprite;
            this.sprites.set(color.id, img);
          }),
      ),
      ...charEntries.map(
        ([id, src]) =>
          new Promise<void>((resolve) => {
            const img = new Image();
            img.decoding = 'async';
            img.onload = () => resolve();
            img.onerror = () => resolve();
            img.src = src;
            this.chars.set(id, img);
          }),
      ),
    ]);
    this.ui.attach({ char: (id) => this.chars.get(id), bubble: (id) => this.sprites.get(id) });
  }

  resize(): number {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(240, rect.width);
    const cssH = Math.max(320, rect.height);
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(cssW * this.dpr);
    this.canvas.height = Math.round(cssH * this.dpr);
    const minWorld = MIN_VIEW_HEIGHT + HUD_H;
    const fit = fitView(cssW, cssH, this.dpr);
    let scale = fit.scale;
    let offsetX = fit.offsetX;
    let worldH = fit.worldH;
    if (worldH < minWorld) {
      // A short window: the playfield keeps its floor, the HUD band sits on top.
      scale = (cssH * this.dpr) / minWorld;
      offsetX = Math.max(0, (cssW * this.dpr - BOARD_WIDTH * scale) / 2);
      worldH = minWorld;
    }
    this.scale = scale;
    this.offsetX = offsetX;
    this.worldH = worldH;
    this.safeTop = this.readSafeTop();
    this.hud = HUD_H + this.safeTop;
    this.ui.setSafeTop(this.safeTop);
    this.ui.setCssScale(this.scale / this.dpr);
    this.ui.setLandscape(cssW > cssH * 1.25 && cssH < 520);
    return this.worldH - this.hud;
  }

  /** The notch / status-bar inset the page exposes as --safe-top, in world units. */
  private readSafeTop(): number {
    try {
      const raw = getComputedStyle(document.documentElement).getPropertyValue('--safe-top');
      const px = parseFloat(raw) || 0;
      return (px * this.dpr) / this.scale;
    } catch {
      return 0;
    }
  }

  /** Height of the HUD band in world units (canvas coordinates start below it). */
  get hudHeight(): number {
    return this.hud;
  }

  /** Screen (client) point → canvas-world point (y = 0 at the top of the canvas). */
  toWorld(clientX: number, clientY: number): Point {
    const rect = this.canvas.getBoundingClientRect();
    const x = ((clientX - rect.left) * this.dpr - this.offsetX) / this.scale;
    const y = ((clientY - rect.top) * this.dpr) / this.scale;
    return { x, y };
  }

  /** Screen (client) point → playfield point (the game's own coordinate space). */
  toGame(clientX: number, clientY: number): Point {
    const p = this.toWorld(clientX, clientY);
    return { x: p.x, y: p.y - this.hud };
  }

  /** Canvas-world point → client (CSS px) point, for automated tap tests. */
  toClient(x: number, y: number): Point {
    const rect = this.canvas.getBoundingClientRect();
    return { x: rect.left + (x * this.scale + this.offsetX) / this.dpr, y: rect.top + (y * this.scale) / this.dpr };
  }

  /* --------------------------------------------------------- game feel FX */

  /** The barrel kicks back and the muzzle flashes when a bubble is launched. */
  kickShoot(): void {
    this.recoilVel = 16;
    this.muzzleFlash = 1;
  }

  /** Start the swap arc; `from` holds the colours before the swap took effect. */
  startSwap(from: {
    current: ColorId;
    next: ColorId;
    currentSpecial: SpecialKind | null;
    nextSpecial: SpecialKind | null;
  }): void {
    this.swapAnim = { t: 0, from };
  }

  /** A wall knock: a little ring + sparks where the bubble hit, and a micro shake. */
  bounceFx(x: number, y: number, side: 'wall' | 'ceiling' = 'wall'): void {
    this.particles.push({
      x,
      y,
      vx: 0,
      vy: 0,
      life: 0.26,
      max: 0.26,
      size: 26,
      color: '#fff3d6',
      ring: true,
      spin: 0,
      rot: 0,
    });
    for (let i = 0; i < 5; i++) {
      const a = (side === 'wall' ? (x < BOARD_WIDTH / 2 ? 0.6 : Math.PI - 0.6) : Math.PI / 2) + (Math.random() - 0.5) * 2.2;
      const speed = 140 + Math.random() * 220;
      const life = 0.22 + Math.random() * 0.2;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        life,
        max: life,
        size: 4 + Math.random() * 4,
        color: '#ffe9c4',
        ring: false,
        shape: 'streak',
        len: 26 + Math.random() * 22,
        spin: 0,
        rot: a,
        lift: 0,
      });
    }
    this.shake(1.8);
  }

  /** Luminous speed streaks thrown out by a pop. */
  streaks(x: number, y: number, color: string, count = 8, power = 1): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = (280 + Math.random() * 380) * power;
      const life = 0.24 + Math.random() * 0.2;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        life,
        max: life,
        size: 4 + Math.random() * 5 * power,
        color,
        ring: false,
        shape: 'streak',
        len: 34 + Math.random() * 34 * power,
        spin: 0,
        rot: a,
        lift: 420,
      });
    }
  }

  burst(x: number, y: number, color: string, count = 12, power = 1): void {
    this.particles.push({
      x,
      y,
      vx: 0,
      vy: 0,
      life: 0.42,
      max: 0.42,
      size: BUBBLE_RADIUS * 0.9 * power,
      color,
      ring: true,
      spin: 0,
      rot: 0,
    });
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + Math.random() * 0.5;
      const speed = (180 + Math.random() * 320) * power;
      const life = 0.5 + Math.random() * 0.45;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        life,
        max: life,
        size: 4 + Math.random() * 9 * power,
        color,
        ring: false,
        spin: (Math.random() - 0.5) * 12,
        rot: Math.random() * Math.PI,
      });
    }
  }

  popup(x: number, y: number, text: string, color: string, size = 34): void {
    this.popups.push({ x, y, life: 1.05, max: 1.05, text, color, size });
  }

  /** The big combo call-out: ×2! ×3! FEVER! — lands with a spring overshoot. */
  comboBanner(combo: number): boolean {
    if (combo < 2) return false;
    const table: Array<[number, string, number]> = [
      [2, '×2!', 72],
      [3, '×3!', 84],
      [4, '×4!', 94],
      [6, t(this.langCache, 'fever'), 100],
    ];
    let pick: [number, string, number] = table[0];
    for (const row of table) if (combo >= row[0]) pick = row;
    const color = combo >= 6 ? '#F3D58E' : combo >= 4 ? '#F2C3A2' : combo >= 3 ? '#FBF0D2' : '#F3D58E';
    this.banners = [{ text: pick[1], color, size: pick[2], life: 0.95, max: 0.95 }];
    this.shake(Math.min(7, 2 + combo * 1.2));
    return true;
  }

  private langCache: Lang = 'ko';

  /** The arcade call-out that lands in the middle of the field. */
  banner(text: string, color: string, size = 76): void {
    // A new combo replaces the old call-out instead of stacking under it.
    this.banners = [{ text, color, size, life: 0.9, max: 0.9 }];
  }

  /** The mascots jump, and hearts fly. `power` 1 is a pop, 3 is a bomb. */
  celebrate(power = 1): void {
    this.joy = Math.max(this.joy, 0.75 + Math.min(0.5, power * 0.12));
    this.joyPower = Math.max(1, power);
  }

  setAiming(on: boolean): void {
    this.aiming = on;
  }

  /** Star-shaped sparks, for the moments that deserve them. */
  sparkle(x: number, y: number, color: string, count = 6, power = 1): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = (90 + Math.random() * 210) * power;
      const life = 0.6 + Math.random() * 0.5;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        life,
        max: life,
        size: 7 + Math.random() * 9 * power,
        color,
        ring: false,
        shape: 'star',
        spin: (Math.random() - 0.5) * 10,
        rot: Math.random() * Math.PI,
        lift: -60,
      });
    }
  }

  /** Little hearts above the mascots when they are happy. */
  hearts(x: number, y: number, count = 4): void {
    for (let i = 0; i < count; i++) {
      const life = 0.9 + Math.random() * 0.5;
      this.particles.push({
        x: x + (Math.random() - 0.5) * 40,
        y,
        vx: (Math.random() - 0.5) * 90,
        vy: -80 - Math.random() * 90,
        life,
        max: life,
        size: 9 + Math.random() * 7,
        color: i % 2 === 0 ? '#ff8cc8' : '#ffd0e6',
        ring: false,
        shape: 'heart',
        spin: (Math.random() - 0.5) * 6,
        rot: (Math.random() - 0.5) * 0.5,
        lift: -50,
      });
    }
  }

  shake(amount: number): void {
    this.shakeAmt = Math.min(18, this.shakeAmt + amount);
  }

  flashScreen(amount = 0.4): void {
    this.flash = Math.max(this.flash, amount);
  }

  /** A quick pair of arcs on the swap badge when the bubbles are traded. */
  pulseSwap(): void {
    this.swapPulse = 1;
  }

  /** Delicate champagne-gold dust motes drifting through the velvet air. */
  private makeMotes(): void {
    const rng = (() => {
      let s = 20261219;
      return () => {
        s = (s * 1103515245 + 12345) & 0x7fffffff;
        return s / 0x7fffffff;
      };
    })();
    this.motes = Array.from({ length: 30 }, () => ({
      x: rng() * BOARD_WIDTH,
      y: rng(),
      r: 1.8 + rng() * rng() * 8,
      phase: rng() * Math.PI * 2,
      speed: 0.008 + rng() * 0.022,
      drift: 6 + rng() * 16,
      alpha: 0.07 + rng() * 0.16,
    }));
  }

  /** A pre-rendered soft gold bokeh dot so 30 motes cost almost nothing per frame. */
  private makeMoteSprite(): void {
    try {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g2 = c.getContext('2d');
      if (!g2) return;
      const g = g2.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, 'rgba(251, 240, 210, 1)');
      g.addColorStop(0.2, 'rgba(243, 213, 142, 0.72)');
      g.addColorStop(0.55, 'rgba(230, 197, 126, 0.2)');
      g.addColorStop(1, 'rgba(230, 197, 126, 0)');
      g2.fillStyle = g;
      g2.beginPath();
      g2.arc(32, 32, 32, 0, Math.PI * 2);
      g2.fill();
      this.moteSprite = c;
    } catch {
      this.moteSprite = null;
    }
  }

  private drawSprite(id: ColorId, x: number, y: number, size = BUBBLE_DIAMETER, alpha = 1, rot = 0): void {
    const img = this.sprites.get(id);
    if (!img || !img.complete || img.naturalWidth === 0) {
      this.ctx.fillStyle = COLORS[id].tint;
      this.ctx.globalAlpha = alpha;
      this.ctx.beginPath();
      this.ctx.arc(x, y, size / 2, 0, Math.PI * 2);
      this.ctx.fill();
      this.ctx.globalAlpha = 1;
      return;
    }
    const ctx = this.ctx;
    ctx.globalAlpha = alpha;
    if (rot !== 0) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.drawImage(img, -size / 2, -size / 2, size, size);
      ctx.restore();
    } else {
      ctx.drawImage(img, x - size / 2, y - size / 2, size, size);
    }
    ctx.globalAlpha = 1;
  }

  /**
   * The two charged bubbles: the classic clean Bomb orb (dark iron sphere with
   * a glowing champagne-gold fuse) and the glossy prismatic Rainbow orb. No
   * characters here — the mascots stay in the Character Collection ladder.
   */
  private drawSpecial(kind: SpecialKind, x: number, y: number, size = BUBBLE_DIAMETER, alpha = 1): void {
    const r = size / 2;
    if (kind === 'bomb') drawBombOrb(this.ctx, x, y, r, this.time, alpha);
    else drawRainbowOrb(this.ctx, x, y, r, this.time, alpha);
  }

  private drawCharSprite(id: CharId, x: number, y: number, size: number, alpha = 1, rot = 0): void {
    const img = this.chars.get(id);
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (img && img.complete && img.naturalWidth > 0) {
      if (rot !== 0) {
        ctx.translate(x, y);
        ctx.rotate(rot);
        ctx.drawImage(img, -size / 2, -size / 2, size, size);
      } else {
        ctx.drawImage(img, x - size / 2, y - size / 2, size, size);
      }
    } else {
      ctx.fillStyle = '#3a2a66';
      ctx.beginPath();
      ctx.arc(x, y, size * 0.46, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** Paints one frame: playfield (below the HUD band) + vignette + canvas UI. */
  render(game: BubbleShooter, dt: number, lang: Lang, ui?: UiState | null): void {
    const ctx = this.ctx;
    const step = Math.min(0.05, dt);
    this.time += step;
    this.langCache = lang;

    // springs: recoil returns to zero, muzzle flash fades, swap arc runs
    this.recoilVel += (-this.recoil * 300 - this.recoilVel * 18) * step;
    this.recoil += this.recoilVel * step;
    if (this.recoil < 0) {
      this.recoil = 0;
      this.recoilVel = 0;
    }
    this.muzzleFlash = Math.max(0, this.muzzleFlash - step * 5.5);
    if (this.swapAnim) {
      this.swapAnim.t += step / 0.2;
      if (this.swapAnim.t >= 1) this.swapAnim = null;
    }

    for (const p of this.particles) {
      p.life -= step;
      if (!p.ring) {
        p.vy += (p.lift ?? 900) * step;
        p.x += p.vx * step;
        p.y += p.vy * step;
        p.vx *= 0.985;
        p.rot += p.spin * step;
      }
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    if (this.particles.length > 420) this.particles = this.particles.slice(-420);
    for (const p of this.popups) {
      p.life -= step;
      p.y -= 62 * step;
    }
    this.popups = this.popups.filter((p) => p.life > 0);
    for (const b of this.banners) b.life -= step;
    this.banners = this.banners.filter((b) => b.life > 0);
    this.joy = Math.max(0, this.joy - step);
    this.shakeAmt *= Math.pow(0.0016, step);
    this.flash = Math.max(0, this.flash - step * 1.8);
    this.swapPulse = Math.max(0, this.swapPulse - step * 2.6);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0a0718';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(this.scale, 0, 0, this.scale, this.offsetX, 0);

    this.drawBackground();

    // The menu is a boutique screen of its own: the velvet midnight backdrop
    // and its drifting gold motes shine straight through, with no board behind
    // it to clutter the medallions and the PLAY button.
    if (ui && ui.screen === 'menu') {
      this.drawVignette();
      this.ui.draw(ctx, ui, dt, this.worldH);
      return;
    }

    const shakeX = (Math.random() - 0.5) * this.shakeAmt;
    const shakeY = (Math.random() - 0.5) * this.shakeAmt;

    // ---- playfield: everything below the HUD band (playfield coordinates) ----
    ctx.save();
    ctx.translate(shakeX, shakeY + this.hud);

    const pressure = game.pressure();
    this.drawDeadline(game, pressure, lang);
    this.drawCeiling();
    this.drawBoard(game);

    if (game.phase === 'ready' && !game.flying) this.drawAim(game);
    this.drawFalling(game);
    this.drawMascots(game, pressure);
    this.drawCannon(game, lang);
    this.drawFlying(game);
    this.drawParticles();
    this.drawPopups();
    this.drawBanners();

    if (this.flash > 0) {
      ctx.fillStyle = `rgba(251, 240, 210,${this.flash * 0.35})`;
      ctx.fillRect(this.viewLeft - 40, -40, this.viewWidth + 80, this.worldH + 80);
    }
    ctx.restore();

    // ---- subtle edge vignette: eyes lock onto the board ----
    this.drawVignette();

    // ---- the whole UI on top: HUD, buttons, menus, panels ----
    if (ui) this.ui.draw(ctx, ui, dt, this.worldH);
  }

  /** Soft dark vignette at the edges of the canvas so the playfield pops. */
  private drawVignette(): void {
    const ctx = this.ctx;
    const cx = this.viewLeft + this.viewWidth / 2;
    const cy = this.hud + (this.worldH - this.hud) * 0.46;
    const outer = Math.max(this.viewWidth, this.worldH) * 0.74;
    const g = ctx.createRadialGradient(cx, cy, outer * 0.52, cx, cy, outer * 1.12);
    g.addColorStop(0, 'rgba(4, 2, 12, 0)');
    g.addColorStop(0.62, 'rgba(4, 2, 12, 0.18)');
    g.addColorStop(1, 'rgba(4, 2, 10, 0.66)');
    ctx.fillStyle = g;
    ctx.fillRect(this.viewLeft - 10, -10, this.viewWidth + 20, this.worldH + 20);
    // faint top shade right under the HUD rail so the board reads as recessed
    const topShade = ctx.createLinearGradient(0, this.hud, 0, this.hud + 64);
    topShade.addColorStop(0, 'rgba(4, 2, 12, 0.38)');
    topShade.addColorStop(1, 'rgba(4, 2, 12, 0)');
    ctx.fillStyle = topShade;
    ctx.fillRect(this.viewLeft - 10, this.hud, this.viewWidth + 20, 64);
    // champagne rim light along the side walls
    const rimL = ctx.createLinearGradient(this.viewLeft, 0, this.viewLeft + 28, 0);
    rimL.addColorStop(0, 'rgba(230, 197, 126, 0.12)');
    rimL.addColorStop(1, 'rgba(230, 197, 126, 0)');
    ctx.fillStyle = rimL;
    ctx.fillRect(this.viewLeft, this.hud, 28, this.worldH - this.hud);
    const rimR = ctx.createLinearGradient(this.viewLeft + this.viewWidth, 0, this.viewLeft + this.viewWidth - 28, 0);
    rimR.addColorStop(0, 'rgba(230, 197, 126, 0.12)');
    rimR.addColorStop(1, 'rgba(230, 197, 126, 0)');
    ctx.fillStyle = rimR;
    ctx.fillRect(this.viewLeft + this.viewWidth - 28, this.hud, 28, this.worldH - this.hud);

    // refined thin champagne-gold playfield rails: an engraved outer line and a
    // fainter inner hairline, fading toward the floor
    ctx.save();
    const top = this.hud - 4;
    const bottom = this.worldH;
    const rail = ctx.createLinearGradient(0, top, 0, bottom);
    rail.addColorStop(0, 'rgba(251, 240, 210, 0.55)');
    rail.addColorStop(0.35, 'rgba(230, 197, 126, 0.30)');
    rail.addColorStop(1, 'rgba(196, 155, 85, 0.15)');
    const railInner = ctx.createLinearGradient(0, top, 0, bottom);
    railInner.addColorStop(0, 'rgba(230, 197, 126, 0.24)');
    railInner.addColorStop(1, 'rgba(230, 197, 126, 0.04)');
    for (const side of [-1, 1]) {
      const x = side < 0 ? 7 : BOARD_WIDTH - 7;
      ctx.strokeStyle = rail;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
      ctx.stroke();
      ctx.strokeStyle = railInner;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x - side * 5, top);
      ctx.lineTo(x - side * 5, bottom);
      ctx.stroke();
    }
    // bottom hairline closing the frame
    const floor = ctx.createLinearGradient(0, 0, BOARD_WIDTH, 0);
    floor.addColorStop(0, 'rgba(230, 197, 126, 0.06)');
    floor.addColorStop(0.5, 'rgba(230, 197, 126, 0.26)');
    floor.addColorStop(1, 'rgba(230, 197, 126, 0.06)');
    ctx.strokeStyle = floor;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(7, bottom - 6);
    ctx.lineTo(BOARD_WIDTH - 7, bottom - 6);
    ctx.stroke();
    ctx.restore();
  }

  /** Left edge of the visible world (negative once the field is letterboxed). */
  private get viewLeft(): number {
    return -this.offsetX / this.scale;
  }

  /** How wide the visible world is, in world units. */
  private get viewWidth(): number {
    return this.canvas.width / this.scale;
  }

  private drawBackground(): void {
    const ctx = this.ctx;
    const left = this.viewLeft - 20;
    const width = this.viewWidth + 40;
    const H = this.worldH;
    const cx = BOARD_WIDTH / 2;
    const cy = H * 0.36;

    // Deep velvety midnight-purple: a warm indigo-plum aura that falls off
    // into #080412 at the edges.
    ctx.fillStyle = LUXE.bgEdge;
    ctx.fillRect(left, -60, width, H + 120);
    const aura = ctx.createRadialGradient(cx, cy, 30, cx, cy, Math.max(this.viewWidth, H) * 0.86);
    aura.addColorStop(0, '#2C1B55');
    aura.addColorStop(0.16, LUXE.bgAura);
    aura.addColorStop(0.5, LUXE.bgMid);
    aura.addColorStop(1, LUXE.bgEdge);
    ctx.fillStyle = aura;
    ctx.fillRect(left, -60, width, H + 120);

    // A quiet champagne breath low behind the turret, so the table feels lit
    // rather than flat.
    const low = ctx.createRadialGradient(cx, H * 0.84, 10, cx, H * 0.84, H * 0.44);
    low.addColorStop(0, 'rgba(214, 174, 95, 0.075)');
    low.addColorStop(0.5, 'rgba(96, 54, 168, 0.07)');
    low.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = low;
    ctx.fillRect(left, H * 0.3, width, H * 0.7);

    // Drifting champagne-gold bokeh dust motes — very light, never noisy.
    for (const m of this.motes) {
      const travel = ((((m.y - this.time * m.speed) % 1.08) + 1.08) % 1.08) - 0.04;
      const y = H * travel;
      const x = m.x + Math.sin(this.time * 0.32 + m.phase) * m.drift;
      const tw = 0.55 + 0.45 * Math.sin(this.time * 0.7 + m.phase);
      const a = m.alpha * (0.55 + 0.45 * tw);
      const d = m.r * 2.4;
      if (this.moteSprite) {
        ctx.globalAlpha = a;
        ctx.drawImage(this.moteSprite, x - d / 2, y - d / 2, d, d);
      } else {
        ctx.globalAlpha = a;
        ctx.fillStyle = LUXE.goldLight;
        ctx.beginPath();
        ctx.arc(x, y, m.r * 0.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawCeiling(): void {
    const ctx = this.ctx;
    ctx.save();
    const grad = ctx.createLinearGradient(0, -6, 0, 40);
    grad.addColorStop(0, 'rgba(26, 16, 54, 0.98)');
    grad.addColorStop(0.55, 'rgba(18, 11, 40, 0.82)');
    grad.addColorStop(1, 'rgba(12, 7, 26, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, -6, BOARD_WIDTH, 46);

    // champagne-gold ceiling rail with a soft warm glow
    ctx.save();
    ctx.shadowColor = 'rgba(230, 197, 126, 0.45)';
    ctx.shadowBlur = 10;
    const rail = ctx.createLinearGradient(0, 0, BOARD_WIDTH, 0);
    rail.addColorStop(0, 'rgba(196, 155, 85, 0.35)');
    rail.addColorStop(0.5, '#E6C57E');
    rail.addColorStop(1, 'rgba(196, 155, 85, 0.35)');
    ctx.strokeStyle = rail;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(0, 34);
    ctx.lineTo(BOARD_WIDTH, 34);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = 'rgba(251, 240, 210, 0.14)';
    ctx.fillRect(0, 38, BOARD_WIDTH, 1);

    // small gold rivets under the rail
    for (let col = 0; col < 8; col++) {
      const x = cellX(0, col);
      ctx.fillStyle = 'rgba(230, 197, 126, 0.55)';
      ctx.beginPath();
      ctx.arc(x, 22, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(251, 240, 210, 0.5)';
      ctx.beginPath();
      ctx.arc(x - 0.7, 21.2, 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawDeadline(game: BubbleShooter, pressure: number, lang: Lang): void {
    const ctx = this.ctx;
    const y = game.deadlineY;
    // Rose-coral (#FF7B8E) only when the row is about to drop (<= 2 shots left).
    const critical = game.cfg.dropEvery > 0 && game.shotsUntilRow <= 2;
    const pulse = critical
      ? 0.55 + 0.4 * Math.abs(Math.sin(this.time * 5.2))
      : 0.4 + 0.12 * Math.abs(Math.sin(this.time * 1.6));
    const line = critical ? '255, 123, 142' : '230, 197, 126';
    ctx.save();
    if (critical || pressure > 0.68) {
      // soft breathing glow under the filament when the stack hangs low
      const glow = ctx.createLinearGradient(0, y - 44, 0, y + 20);
      glow.addColorStop(0, `rgba(${line}, 0)`);
      glow.addColorStop(0.7, `rgba(${line}, ${(critical ? 0.16 : 0.1) * pulse})`);
      glow.addColorStop(1, `rgba(${line}, 0)`);
      ctx.fillStyle = glow;
      ctx.fillRect(0, y - 44, BOARD_WIDTH, 64);
    }
    // faint engraved hairline
    ctx.strokeStyle = `rgba(${line}, ${critical ? 0.32 : 0.18})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(BOARD_WIDTH, y);
    ctx.stroke();
    // the glowing filament: fine round beads sliding slowly along the line
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = `rgba(${line}, ${Math.min(1, pulse + (critical ? 0.2 : 0.1))})`;
    ctx.shadowColor = `rgba(${line}, ${critical ? 0.85 : 0.55})`;
    ctx.shadowBlur = critical ? 12 : 8;
    ctx.lineWidth = critical ? 3.6 : 2.6;
    ctx.setLineDash([0.1, 14]);
    ctx.lineDashOffset = -this.time * (critical ? 42 : 16);
    ctx.beginPath();
    ctx.moveTo(6, y);
    ctx.lineTo(BOARD_WIDTH - 6, y);
    ctx.stroke();
    ctx.restore();
    // tiny diamond end caps
    for (const x of [14, BOARD_WIDTH - 14]) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = `rgba(${line}, ${0.75 * pulse + 0.15})`;
      ctx.fillRect(-2.6, -2.6, 5.2, 5.2);
      ctx.restore();
    }
    ctx.restore();
    if (pressure > 0.72) {
      ctx.save();
      ctx.font = '800 22px "Trebuchet MS", system-ui, sans-serif';
      ctx.fillStyle = critical
        ? `rgba(255, 160, 172, ${0.6 + 0.4 * Math.abs(Math.sin(this.time * 5))})`
        : `rgba(243, 213, 142, ${0.6 + 0.25 * Math.abs(Math.sin(this.time * 2))})`;
      ctx.textAlign = 'right';
      ctx.fillText(t(lang, 'danger'), BOARD_WIDTH - 20, y - 16);
      ctx.restore();
    }
  }

  private drawBoard(game: BubbleShooter): void {
    const ctx = this.ctx;
    // soft bed behind the stack so the art's glass edge never sits on raw background
    ctx.save();
    for (const bubble of game.bubbles()) {
      const x = cellX(bubble.row, bubble.col);
      const y = cellY(bubble.row, game.topRow, game.ceilingY);
      ctx.fillStyle = 'rgba(8, 4, 20, 0.58)';
      ctx.beginPath();
      ctx.arc(x, y + 3, BUBBLE_RADIUS - 1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    for (const bubble of game.bubbles()) {
      this.drawSprite(bubble.color, cellX(bubble.row, bubble.col), cellY(bubble.row, game.topRow, game.ceilingY), BUBBLE_DIAMETER + 1);
    }
    // the rescue target is Golden Crown King Komi: the bubble's own colour ring
    // stays visible so it still matches, with a pulsing gold ring + crown star on top
    for (const bubble of game.bubbles()) {
      if (!bubble.treasure) continue;
      const x = cellX(bubble.row, bubble.col);
      const y = cellY(bubble.row, game.topRow, game.ceilingY);
      const pulse = 0.55 + 0.45 * Math.abs(Math.sin(this.time * 2.6));
      ctx.save();
      // colour ring of the bubble underneath (so colour matching stays readable)
      ctx.strokeStyle = COLORS[bubble.color].tint;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(x, y, BUBBLE_RADIUS - 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      // king komi portrait
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, BUBBLE_RADIUS - 5, 0, Math.PI * 2);
      ctx.clip();
      const pop = 1 + 0.04 * Math.sin(this.time * 3.2);
      this.drawCharSprite('kingKomi', x, y, BUBBLE_DIAMETER * 1.06 * pop);
      ctx.restore();
      ctx.save();
      ctx.shadowColor = 'rgba(255,200,80,0.95)';
      ctx.shadowBlur = 14;
      ctx.strokeStyle = `rgba(255,214,120,${pulse})`;
      ctx.lineWidth = 4.5;
      ctx.setLineDash([10, 8]);
      ctx.lineDashOffset = -this.time * 26;
      ctx.beginPath();
      ctx.arc(x, y, BUBBLE_RADIUS + 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = `rgba(255,214,120,${0.9 * pulse})`;
      starPath(ctx, x, y - BUBBLE_RADIUS - 12, 8, 5);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawAim(game: BubbleShooter): void {
    const ctx = this.ctx;
    const { trace, cell } = game.aim();
    const points = trace.points;
    const tint = COLORS[game.current].glow;

    // dotted path, fading with distance
    let travelled = 0;
    const spacing = 26;
    const total = trace.length;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      const seg = Math.hypot(b.x - a.x, b.y - a.y);
      let d = 0;
      while (d < seg) {
        const t01 = d / seg;
        const x = a.x + (b.x - a.x) * t01;
        const y = a.y + (b.y - a.y) * t01;
        const along = travelled + d;
        const fade = Math.max(0.18, 1 - along / Math.max(620, total * 1.25));
        ctx.globalAlpha = 0.85 * fade;
        ctx.fillStyle = tint;
        ctx.beginPath();
        ctx.arc(x, y, 5.2 - 1.4 * (1 - fade), 0, Math.PI * 2);
        ctx.fill();
        d += spacing;
      }
      travelled += seg;
    }
    ctx.globalAlpha = 1;

    if (cell) {
      const cx = cellX(cell.row, cell.col);
      const cy = cellY(cell.row, game.topRow, game.ceilingY);
      ctx.save();
      ctx.setLineDash([8, 8]);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(251, 240, 210, 0.5)';
      ctx.beginPath();
      ctx.arc(cx, cy, BUBBLE_RADIUS - 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      ctx.globalAlpha = 0.16;
      ctx.fillStyle = COLORS[game.current].glow;
      ctx.beginPath();
      ctx.arc(cx, cy, BUBBLE_RADIUS - 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    } else if (trace.hitBubble) {
      // board is packed — mark what the shot would touch
      const c = trace.hitBubble;
      ctx.strokeStyle = 'rgba(255,120,140,0.6)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(c.x, c.y, BUBBLE_RADIUS - 2, 0, Math.PI * 2);
      ctx.stroke();
    }

    // a chevron at each wall bounce, so a double bounce is easy to read
    for (let i = 1; i <= trace.bounces && i < points.length - 1; i++) {
      const p = points[i];
      const goingRight = p.x >= BOARD_WIDTH / 2;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.globalAlpha = 0.95;
      ctx.strokeStyle = '#FBF0D2';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, 11, goingRight ? -1.0 : Math.PI - 1.0, goingRight ? 1.0 : Math.PI + 1.0);
      ctx.stroke();
      ctx.fillStyle = 'rgba(251, 240, 210, 0.9)';
      ctx.beginPath();
      ctx.arc(0, 0, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    // a bomb shows exactly what it would take out; a rainbow shows its prism
    if (game.currentSpecial === 'bomb') {
      const at = trace.hit;
      ctx.save();
      ctx.setLineDash([12, 10]);
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(255,150,90,0.72)';
      ctx.beginPath();
      ctx.arc(at.x, at.y, game.blastRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255,140,80,0.09)';
      ctx.beginPath();
      ctx.arc(at.x, at.y, game.blastRadius, 0, Math.PI * 2);
      ctx.fill();
      for (const bubble of game.bubbles()) {
        const bx = cellX(bubble.row, bubble.col);
        const by = cellY(bubble.row, game.topRow, game.ceilingY);
        if (Math.hypot(bx - at.x, by - at.y) > game.blastRadius) continue;
        ctx.strokeStyle = 'rgba(255,170,120,0.85)';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(bx, by, BUBBLE_RADIUS - 3, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    } else if (game.currentSpecial === 'rainbow' && cell) {
      const cx = cellX(cell.row, cell.col);
      const cy = cellY(cell.row, game.topRow, game.ceilingY);
      const tints = [COLORS.violet.tint, COLORS.red.tint, COLORS.gold.tint, COLORS.mint.tint, COLORS.sky.tint, COLORS.pink.tint];
      ctx.save();
      for (let i = 0; i < tints.length; i++) {
        const a = (i / tints.length) * Math.PI * 2 + this.time * 1.6;
        ctx.fillStyle = tints[i];
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * (BUBBLE_RADIUS + 12), cy + Math.sin(a) * (BUBBLE_RADIUS + 12), 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    }
  }

  private drawCannon(game: BubbleShooter, lang: Lang): void {
    const ctx = this.ctx;
    const px = game.launcherX;
    const py = game.launcherY;
    const R = BUBBLE_RADIUS;
    const baseY = game.height - 72;
    const angle = game.angle;

    /* ---- the launch dock: midnight-velvet plinth with a brushed-gold plate ---- */
    ctx.save();
    // soft grounded shadow
    const shadow = ctx.createRadialGradient(px, baseY + 58, 8, px, baseY + 58, 170);
    shadow.addColorStop(0, 'rgba(0, 0, 0, 0.6)');
    shadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = shadow;
    ctx.beginPath();
    ctx.ellipse(px, baseY + 58, 170, 24, 0, 0, Math.PI * 2);
    ctx.fill();

    const pw = 236;
    const ph = 70;
    // plinth body
    const plinth = ctx.createLinearGradient(0, baseY, 0, baseY + ph);
    plinth.addColorStop(0, '#30205E');
    plinth.addColorStop(0.45, '#1C123C');
    plinth.addColorStop(1, '#0F0922');
    roundRect(ctx, px - pw / 2, baseY, pw, ph, 30);
    ctx.fillStyle = plinth;
    ctx.fill();
    // champagne-gold rim
    const rim = ctx.createLinearGradient(0, baseY, 0, baseY + ph);
    rim.addColorStop(0, 'rgba(251, 240, 210, 0.72)');
    rim.addColorStop(0.5, 'rgba(230, 197, 126, 0.46)');
    rim.addColorStop(1, 'rgba(138, 101, 38, 0.42)');
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = rim;
    roundRect(ctx, px - pw / 2 + 0.75, baseY + 0.75, pw - 1.5, ph - 1.5, 29);
    ctx.stroke();
    // engraved inner inlay
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(251, 240, 210, 0.10)';
    roundRect(ctx, px - pw / 2 + 6, baseY + 6, pw - 12, ph - 12, 24);
    ctx.stroke();

    // brushed-gold dock plate (elliptical brass band) sitting on the plinth
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(px, baseY + 13, pw / 2 - 22, 15, 0, 0, Math.PI * 2);
    const brass = ctx.createLinearGradient(px - 96, 0, px + 96, 0);
    brass.addColorStop(0, '#7A5820');
    brass.addColorStop(0.22, '#C49B55');
    brass.addColorStop(0.48, '#FBF0D2');
    brass.addColorStop(0.62, '#F3D58E');
    brass.addColorStop(0.84, '#B4883F');
    brass.addColorStop(1, '#6E4E1A');
    ctx.fillStyle = brass;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(31, 17, 51, 0.55)';
    ctx.stroke();
    // engraved rings inside the plate
    ctx.beginPath();
    ctx.ellipse(px, baseY + 13, pw / 2 - 46, 8, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(31, 17, 51, 0.42)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(px, baseY + 12, pw / 2 - 56, 5, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(251, 240, 210, 0.4)';
    ctx.lineWidth = 0.9;
    ctx.stroke();
    ctx.restore();

    // delicate engraved ring arcs around the muzzle (fixed to the turret)
    ctx.save();
    ctx.strokeStyle = 'rgba(230, 197, 126, 0.34)';
    ctx.lineWidth = 1.3;
    for (const [a0, a1] of [
      [-2.62, -0.52],
      [0.52, 2.62],
    ] as const) {
      ctx.beginPath();
      ctx.arc(px, py, R + 29, a0, a1);
      ctx.stroke();
    }
    // tiny diamond pips at the arc ends
    for (const a of [-2.62, -0.52, 0.52, 2.62]) {
      ctx.save();
      ctx.translate(px + Math.cos(a) * (R + 29), py + Math.sin(a) * (R + 29));
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = 'rgba(230, 197, 126, 0.55)';
      ctx.fillRect(-2.4, -2.4, 4.8, 4.8);
      ctx.restore();
    }
    ctx.restore();

    // soft champagne glow pooled where the loaded bubble rests
    const pool = ctx.createRadialGradient(px, py + 8, 6, px, py + 8, R + 34);
    pool.addColorStop(0, 'rgba(243, 213, 142, 0.16)');
    pool.addColorStop(0.55, 'rgba(230, 197, 126, 0.06)');
    pool.addColorStop(1, 'rgba(230, 197, 126, 0)');
    ctx.fillStyle = pool;
    ctx.beginPath();
    ctx.arc(px, py + 8, R + 34, 0, Math.PI * 2);
    ctx.fill();

    // barrel points where the cannon aims; it kicks back on every shot
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(angle);
    const kick = Math.min(1, this.recoil * 0.55) * 26;
    ctx.translate(0, kick);
    const bLen = R + 44;
    // midnight-velvet barrel
    const barrel = ctx.createLinearGradient(-23, 0, 23, 0);
    barrel.addColorStop(0, '#3C2A6C');
    barrel.addColorStop(0.35, '#251848');
    barrel.addColorStop(0.7, '#181036');
    barrel.addColorStop(1, '#0E0822');
    roundRect(ctx, -21, -bLen, 42, bLen, 17);
    ctx.fillStyle = barrel;
    ctx.fill();
    // gold rails along the barrel edges
    const railG = ctx.createLinearGradient(0, -bLen, 0, 0);
    railG.addColorStop(0, '#F3D58E');
    railG.addColorStop(0.5, 'rgba(216, 174, 95, 0.55)');
    railG.addColorStop(1, 'rgba(196, 155, 85, 0.75)');
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = railG;
    roundRect(ctx, -21, -bLen, 42, bLen, 17);
    ctx.stroke();
    // centre inlay line
    ctx.beginPath();
    ctx.moveTo(0, -bLen + 18);
    ctx.lineTo(0, -R - 4);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(230, 197, 126, 0.32)';
    ctx.stroke();
    // brushed-gold muzzle collar
    const collar = ctx.createLinearGradient(-24, 0, 24, 0);
    collar.addColorStop(0, '#7A5820');
    collar.addColorStop(0.28, '#D8AE5F');
    collar.addColorStop(0.5, '#FBF0D2');
    collar.addColorStop(0.74, '#C49B55');
    collar.addColorStop(1, '#6E4E1A');
    roundRect(ctx, -24, -bLen - 4, 48, 17, 8.5);
    ctx.fillStyle = collar;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(31, 17, 51, 0.42)';
    ctx.stroke();
    // brass recoil plate at the root of the barrel (peeks out under the bubble)
    const plate = ctx.createLinearGradient(0, -30, 0, 2);
    plate.addColorStop(0, '#F3D58E');
    plate.addColorStop(0.55, '#C49B55');
    plate.addColorStop(1, '#8A6526');
    roundRect(ctx, -34, -28, 68, 30, 12);
    ctx.fillStyle = plate;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(31, 17, 51, 0.45)';
    ctx.stroke();
    ctx.restore();

    // muzzle flash: a champagne ring right after a launch
    if (this.muzzleFlash > 0) {
      const k = this.muzzleFlash;
      const fx = px + Math.sin(angle) * (R + 42);
      const fy = py - Math.cos(angle) * (R + 42);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(251, 240, 210, ${0.75 * k})`;
      ctx.lineWidth = 8 * k + 1;
      ctx.beginPath();
      ctx.arc(fx, fy, 16 + (1 - k) * 46, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // charge gauge: a crisp champagne ring that fills as pops and combos land
    const ratio = game.chargeRatio;
    ctx.save();
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(230, 197, 126, 0.16)';
    ctx.beginPath();
    ctx.arc(px, py, R + 17, 0, Math.PI * 2);
    ctx.stroke();
    if (ratio > 0) {
      const armed = game.currentSpecial !== null;
      const pulse = armed ? 0.72 + 0.28 * Math.abs(Math.sin(this.time * 5.5)) : 1;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.shadowColor = `rgba(243, 213, 142, ${0.75 * pulse})`;
      ctx.shadowBlur = armed ? 14 : 8;
      ctx.strokeStyle = armed ? `rgba(251, 240, 210, ${pulse})` : '#E6C57E';
      ctx.lineWidth = armed ? 7 : 6;
      ctx.beginPath();
      ctx.arc(px, py, R + 17, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
      ctx.stroke();
      ctx.restore();
      if (!armed) {
        // a bright ivory bead at the tip of the gauge
        const a = -Math.PI / 2 + Math.PI * 2 * ratio;
        const bx = px + Math.cos(a) * (R + 17);
        const by = py + Math.sin(a) * (R + 17);
        ctx.save();
        ctx.shadowColor = 'rgba(243, 213, 142, 0.9)';
        ctx.shadowBlur = 8;
        ctx.fillStyle = '#FBF0D2';
        ctx.beginPath();
        ctx.arc(bx, by, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();

    // the bubbles on the muzzle and in the next slot — they trade places along
    // two little arcs while a swap is animating
    const nx = game.nextX;
    const ny = py;
    const swap = this.swapAnim;
    const backDx = -Math.sin(angle) * this.recoil * 9;
    const backDy = Math.cos(angle) * this.recoil * 9;
    if (swap) {
      const sw = easeInOutCubic(swap.t);
      const arc = Math.sin(Math.PI * sw) * 52;
      const cx1 = nx + (px - nx) * sw;
      const cy1 = py - arc;
      const cx2 = px + (nx - px) * sw;
      const cy2 = py + arc;
      this.drawBubbleAt(swap.from.current, swap.from.currentSpecial, cx1, cy1, BUBBLE_DIAMETER * 1.02, 1);
      this.drawBubbleAt(swap.from.next, swap.from.nextSpecial, cx2, cy2, BUBBLE_DIAMETER * 0.84, 1);
      ctx.save();
      ctx.strokeStyle = `rgba(243, 213, 142, ${0.6 * Math.sin(Math.PI * sw)})`;
      ctx.lineWidth = 2.4;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(nx, py);
      ctx.quadraticCurveTo((nx + px) / 2, py - 60, px, py);
      ctx.stroke();
      ctx.restore();
    } else {
      // current bubble on the muzzle — a charged one wears its clean classic orb art
      this.drawBubbleAt(game.current, game.currentSpecial, px + backDx, py + backDy, BUBBLE_DIAMETER * 1.02, 1);
      if (game.currentSpecial) {
        ctx.save();
        ctx.font = '800 15px "Trebuchet MS", system-ui, sans-serif';
        ctx.textAlign = 'center';
        const label = game.currentSpecial === 'bomb' ? t(lang, 'specialBomb') : t(lang, 'specialRainbow');
        const ly = py - R - 48;
        const width = ctx.measureText(label).width + 26;
        roundRect(ctx, px - width / 2, ly - 14, width, 26, 13);
        ctx.fillStyle = 'rgba(16, 10, 34, 0.84)';
        ctx.fill();
        ctx.lineWidth = 1.1;
        ctx.strokeStyle = 'rgba(230, 197, 126, 0.62)';
        ctx.stroke();
        ctx.fillStyle = '#F3D58E';
        ctx.fillText(label, px, ly + 0.5);
        ctx.restore();
      }
      // next bubble slot: a velvet-glass ring with a gold hairline
      ctx.save();
      ctx.beginPath();
      ctx.arc(nx, ny, R * 1.12, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(16, 10, 34, 0.62)';
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = 'rgba(230, 197, 126, 0.42)';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(nx, ny, R * 1.12 + 4.5, 0, Math.PI * 2);
      ctx.lineWidth = 0.9;
      ctx.strokeStyle = 'rgba(230, 197, 126, 0.16)';
      ctx.stroke();
      ctx.restore();
      this.drawBubbleAt(game.next, game.nextSpecial, nx, ny, BUBBLE_DIAMETER * 0.84, 1, 0.84);
      ctx.save();
      ctx.font = '700 14px "Trebuchet MS", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(251, 246, 236, 0.62)';
      ctx.textAlign = 'center';
      ctx.fillText(t(lang, 'next'), nx, ny - R * 1.62);
      ctx.restore();
    }
    ctx.restore();
  }

  /** Draws a bubble (or its clean classic special orb) at a point. */
  private drawBubbleAt(
    color: ColorId,
    special: SpecialKind | null,
    x: number,
    y: number,
    size: number,
    alpha = 1,
    plainScale = 1,
  ): void {
    if (special) this.drawSpecial(special, x, y, size * 0.97, alpha);
    else this.drawSprite(color, x, y, size * plainScale, alpha);
  }

  /**
   * Komi and Momo watching from the side of the launcher.
   *
   * They are the living character companions cut from the 2026-12-19 close-up
   * sheets, and they react to the run: idle with their basic portraits, lean in
   * (princess Komi / beret Momo) while the player aims, swap to Flower-Crown
   * Komi and King Momo / Golfer Momo on a big combo cheer, and worry (idol Komi
   * with sweat drops) when the stack hangs low near the danger line.
   */
  private drawMascots(game: BubbleShooter, pressure: number): void {
    const baseY = game.height - 56;
    const joyful = this.joy > 0;
    const tense = pressure > 0.58 && !joyful;
    if (joyful && this.time - this.lastHeart > 0.24) {
      this.lastHeart = this.time;
      this.hearts(168, baseY - 100, 2);
      this.hearts(254, baseY - 86, 2);
    }
    const cheerFlip = Math.floor(this.time * 2.4) % 2 === 0;
    const komi: CharId = joyful ? 'komiFlower' : tense ? 'komiIdol' : this.aiming ? 'komiPrincess' : 'komiRibbon';
    const momo: CharId = joyful ? (cheerFlip ? 'kingMomo' : 'momoGolfer') : tense || this.aiming ? 'momoBeret' : 'momoHoodie';
    this.drawMascot(komi, 140, baseY, 94, 0.0, game.angle, joyful, tense);
    this.drawMascot(momo, 254, baseY, 76, 1.9, game.angle, joyful, tense);
  }

  private drawMascot(
    id: CharId,
    x0: number,
    baseY: number,
    size: number,
    phase: number,
    angle: number,
    joyful: boolean,
    tense: boolean,
  ): void {
    const ctx = this.ctx;
    const t = this.time;
    const leanIn = this.aiming && !joyful && !tense;
    const hop = joyful
      ? -Math.abs(Math.sin((1.25 - this.joy) * Math.PI * 2.4)) * (6 + 6 * this.joyPower)
      : 0;
    const bob = Math.sin(t * 2.1 + phase) * 2.6;
    const tremble = tense ? Math.sin(t * 46 + phase) * 2.6 : 0;
    const look = Math.sin(angle) * 5;
    const x = x0 + tremble + look;
    const y = baseY - size * 0.46 + bob + hop;
    const squash = joyful ? 1 + 0.08 * Math.sin((1.25 - this.joy) * Math.PI * 2.4) : 1;
    const grow = leanIn ? 1.05 : 1;

    // A little glowing pad so the pair read as two characters standing at the
    // cannon, not as bubbles that dropped out of the board.
    ctx.save();
    ctx.translate(x, baseY + 4);
    const pad = ctx.createRadialGradient(0, 0, 2, 0, 0, size * 0.48);
    pad.addColorStop(0, tense ? 'rgba(255, 123, 142, 0.42)' : joyful ? 'rgba(243, 213, 142, 0.5)' : 'rgba(214, 174, 95, 0.34)');
    pad.addColorStop(1, 'rgba(196, 155, 85, 0)');
    ctx.fillStyle = pad;
    ctx.beginPath();
    ctx.ellipse(0, 0, size * 0.48, size * 0.17, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(x, y);
    // squash keeps the bottom on the floor: scale around the lower edge
    ctx.translate(0, size * 0.46);
    ctx.scale((1 / squash) * grow, squash * grow);
    ctx.translate(0, -size * 0.46);

    ctx.fillStyle = 'rgba(4,2,12,0.34)';
    ctx.beginPath();
    ctx.ellipse(0, size * 0.5, size * 0.34, size * 0.075, 0, 0, Math.PI * 2);
    ctx.fill();

    this.drawCharSprite(id, 0, 0, size);

    if (tense) {
      // two beads of sweat and a bristling spark: the pair is holding its breath
      const drops: Array<[number, number, number]> = [
        [0.34, -0.32, 0.12],
        [0.2, -0.42, 0.08],
      ];
      for (const [dx, dy, scale] of drops) {
        const sx = size * dx;
        const sy = size * dy;
        const h = size * scale;
        ctx.fillStyle = 'rgba(168,230,255,0.95)';
        ctx.beginPath();
        ctx.moveTo(sx, sy - h);
        ctx.quadraticCurveTo(sx + h * 0.72, sy, sx, sy + h * 0.42);
        ctx.quadraticCurveTo(sx - h * 0.72, sy, sx, sy - h);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.beginPath();
        ctx.ellipse(sx - h * 0.18, sy - h * 0.12, h * 0.16, h * 0.24, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(255,214,120,0.95)';
      ctx.lineWidth = size * 0.035;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-size * 0.46, -size * 0.42);
      ctx.lineTo(-size * 0.37, -size * 0.53);
      ctx.lineTo(-size * 0.28, -size * 0.42);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawBanners(): void {
    const ctx = this.ctx;
    const playH = this.worldH - this.hud;
    for (const b of this.banners) {
      const elapsed = b.max - b.life;
      // spring pop-in (overshoot) → floating → ease-out fade
      const pop = easeOutBack(clamp01(elapsed / 0.24), 2.2);
      const scale = 0.35 + 0.65 * pop;
      const alpha = easeOutCubic(clamp01(elapsed / 0.09)) * clamp01(b.life / 0.26);
      const rise = (1 - easeOutCubic(clamp01(elapsed / 0.5))) * 34;
      const y = playH * 0.4 - elapsed * 22 + rise;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(BOARD_WIDTH / 2, y);
      ctx.rotate(Math.sin(elapsed * 9) * 0.03 * Math.exp(-elapsed * 3));
      ctx.scale(scale, scale);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${b.size}px "Trebuchet MS", system-ui, sans-serif`;
      ctx.lineWidth = b.size * 0.2;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(10,4,22,0.75)';
      ctx.strokeText(b.text, 0, 0);
      const glow = ctx.createLinearGradient(0, -b.size * 0.55, 0, b.size * 0.55);
      glow.addColorStop(0, '#ffffff');
      glow.addColorStop(0.5, b.color);
      glow.addColorStop(1, b.color);
      ctx.fillStyle = glow;
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 22;
      ctx.fillText(b.text, 0, 0);
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.font = `900 ${b.size * 0.98}px "Trebuchet MS", system-ui, sans-serif`;
      ctx.restore();
    }
  }

  private drawFlying(game: BubbleShooter): void {
    const pos = game.position();
    if (!pos || !game.flying) return;
    const color = game.flying.color;
    const special = game.flying.special;
    const ctx = this.ctx;
    const tint = special === 'bomb' ? '#ffb45c' : special === 'rainbow' ? '#c8a8ff' : COLORS[color].glow;

    // 1) luminous ribbon: a tapered, additive glow laid along the last ~150
    //    world units of the path — the fast bubble smears light behind it.
    const SEG = 10;
    const BACK = 160;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    let prev: Point | null = null;
    for (let i = 0; i <= SEG; i++) {
      const d = (i / SEG) * BACK;
      const p = pointAlong(game, d);
      if (!p) break;
      if (prev) {
        const k = 1 - i / SEG; // 1 at the bubble → 0 at the tail
        ctx.globalAlpha = 0.34 * k;
        ctx.strokeStyle = tint;
        ctx.lineWidth = 28 + 46 * k;
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        ctx.globalAlpha = 0.5 * k;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 6 + 16 * k;
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      }
      prev = p;
    }
    ctx.restore();

    // 2) soft ghost bubbles fading out behind the shot
    for (let i = 5; i >= 1; i--) {
      const back = pointAlong(game, i * 26);
      if (!back) continue;
      const a = 0.26 * (1 - i / 6);
      if (special) this.drawSpecial(special, back.x, back.y, BUBBLE_DIAMETER * (1 - i * 0.05), a);
      else this.drawSprite(color, back.x, back.y, BUBBLE_DIAMETER * (1 - i * 0.045), a);
    }
    // 3) the bubble itself, with a tiny motion stretch along its direction
    const p1 = pointAlong(game, 0) ?? pos;
    const p2 = pointAlong(game, 14);
    const dirX = p2 ? p1.x - p2.x : 0;
    const dirY = p2 ? p1.y - p2.y : -1;
    const stretch = 1.1;
    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.rotate(Math.atan2(dirY, dirX) + Math.PI / 2);
    ctx.scale(1, stretch);
    ctx.translate(-pos.x, -pos.y);
    if (special) this.drawSpecial(special, pos.x, pos.y, BUBBLE_DIAMETER);
    else this.drawSprite(color, pos.x, pos.y, BUBBLE_DIAMETER);
    ctx.restore();
  }

  private drawFalling(game: BubbleShooter): void {
    const ctx = this.ctx;
    for (const f of game.falling) {
      const alpha = Math.min(1, f.life / 0.7);
      const sz = BUBBLE_DIAMETER * (0.9 + 0.1 * (1 - f.life / 2.4));
      // motion-blur copies trailing against the velocity, fading with distance
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 1; i <= 3; i++) {
        const back = i * 0.03;
        const gx = f.x - f.vx * back;
        const gy = f.y - f.vy * back;
        ctx.globalAlpha = alpha * (0.22 - i * 0.055);
        ctx.fillStyle = COLORS[f.color].glow;
        ctx.beginPath();
        ctx.arc(gx, gy, BUBBLE_RADIUS * (0.94 - i * 0.08), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      this.drawSprite(f.color, f.x, f.y, sz, alpha, f.rot);
    }
  }

  private drawParticles(): void {
    const ctx = this.ctx;
    for (const p of this.particles) {
      const k = Math.max(0, p.life / p.max);
      if (p.ring) {
        const grow = 1.5 - easeOutCubic(1 - k) * 1.1;
        ctx.globalAlpha = 0.55 * k;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 6 * k + 1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * grow, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.shape === 'streak') {
        // motion-blur spark: a glowing line stretched along its velocity
        const speed = Math.hypot(p.vx, p.vy);
        const len = (p.len ?? 30) * (0.4 + 0.6 * k);
        const ux = speed > 1 ? p.vx / speed : Math.cos(p.rot);
        const uy = speed > 1 ? p.vy / speed : Math.sin(p.rot);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.85 * k;
        ctx.strokeStyle = p.color;
        ctx.lineCap = 'round';
        ctx.lineWidth = p.size * (0.6 + 0.6 * k);
        ctx.beginPath();
        ctx.moveTo(p.x - ux * len, p.y - uy * len);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        ctx.globalAlpha = 0.7 * k;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = p.size * 0.35;
        ctx.beginPath();
        ctx.moveTo(p.x - ux * len * 0.45, p.y - uy * len * 0.45);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.globalAlpha = 0.9 * k;
        ctx.fillStyle = p.color;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        if (p.shape === 'star') {
          starPath(ctx, 0, 0, p.size, 5);
          ctx.fill();
        } else if (p.shape === 'heart') {
          heartPath(ctx, p.size);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size, p.size * 0.62, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawPopups(): void {
    const ctx = this.ctx;
    for (const p of this.popups) {
      const k = p.life / p.max;
      const born = 1 - k;
      const pop = easeOutBack(clamp01(born / 0.22), 2.4);
      const scale = 0.55 + 0.45 * pop;
      ctx.save();
      ctx.globalAlpha = Math.min(1, k * 1.6);
      ctx.translate(p.x, p.y);
      ctx.scale(scale, scale);
      ctx.font = `800 ${p.size}px "Trebuchet MS", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 6;
      ctx.strokeStyle = 'rgba(8,4,20,0.55)';
      ctx.strokeText(p.text, 0, 0);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, 0, 0);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
}

function pointAlong(game: BubbleShooter, back: number): Point | null {
  const shot = game.flying;
  if (!shot) return null;
  const d = Math.max(0, shot.travel - back);
  const pts = shot.trace.points;
  let travelled = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    if (travelled + seg >= d) {
      const t01 = seg === 0 ? 0 : (d - travelled) / seg;
      return { x: a.x + (b.x - a.x) * t01, y: a.y + (b.y - a.y) * t01 };
    }
    travelled += seg;
  }
  return null;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function starPath(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, points: number): void {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const radius = i % 2 === 0 ? r : r * 0.46;
    const a = (Math.PI * i) / points - Math.PI / 2;
    const sx = x + Math.cos(a) * radius;
    const sy = y + Math.sin(a) * radius;
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.closePath();
}

function heartPath(ctx: CanvasRenderingContext2D, r: number): void {
  ctx.beginPath();
  ctx.moveTo(0, r * 0.75);
  ctx.bezierCurveTo(-r * 1.1, r * 0.05, -r * 0.75, -r * 0.85, 0, -r * 0.3);
  ctx.bezierCurveTo(r * 0.75, -r * 0.85, r * 1.1, r * 0.05, 0, r * 0.75);
  ctx.closePath();
}

