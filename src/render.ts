/**
 * Canvas renderer.
 *
 * The board is drawn in "world units": 720 wide, however tall the device
 * leaves room for. That keeps one coordinate system for the game logic, the
 * aim maths and the tests, and the renderer only has to apply one scale.
 */

import { BUBBLE_RADIUS, BUBBLE_DIAMETER, BOARD_WIDTH, cellX, cellY } from './core/hex';
import { COLORS, MIN_VIEW_HEIGHT } from './core/config';
import { fitView } from './core/view';
import type { BubbleShooter } from './core/game';
import type { ColorId, Lang, Point, SpecialKind } from './core/types';
import { t } from './i18n';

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
  /** A star or a heart instead of a round spark. */
  shape?: 'star' | 'heart';
  spin: number;
  rot: number;
  /** Hearts and sparkles drift up instead of falling. */
  lift?: number;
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
  private stars: Array<{ x: number; y: number; r: number; phase: number }> = [];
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

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('canvas 2d context unavailable');
    this.ctx = ctx;
    this.makeStars();
  }

  get worldHeight(): number {
    return this.worldH;
  }

  /** Preloads the six bubble sprites. Resolves when every one is decoded. */
  async load(): Promise<void> {
    const entries = Object.values(COLORS);
    await Promise.all(
      entries.map(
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
    );
  }

  resize(): number {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(240, rect.width);
    const cssH = Math.max(320, rect.height);
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(cssW * this.dpr);
    this.canvas.height = Math.round(cssH * this.dpr);
    const fit = fitView(this.canvas.width / this.dpr, this.canvas.height / this.dpr, this.dpr);
    this.scale = fit.scale;
    this.offsetX = fit.offsetX;
    this.worldH = Math.max(MIN_VIEW_HEIGHT, fit.worldH);
    return this.worldH;
  }

  /** Screen (client) point → world point. */
  toWorld(clientX: number, clientY: number): Point {
    const rect = this.canvas.getBoundingClientRect();
    const x = ((clientX - rect.left) * this.dpr - this.offsetX) / this.scale;
    const y = ((clientY - rect.top) * this.dpr) / this.scale;
    return { x, y };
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

  private makeStars(): void {
    const rng = (() => {
      let s = 20261120;
      return () => {
        s = (s * 1103515245 + 12345) & 0x7fffffff;
        return s / 0x7fffffff;
      };
    })();
    this.stars = Array.from({ length: 44 }, () => ({
      x: rng() * BOARD_WIDTH,
      y: rng(),
      r: 0.8 + rng() * 1.8,
      phase: rng() * Math.PI * 2,
    }));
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

  /** The two charged bubbles have their own art — no sprite, so they read at a glance. */
  private drawSpecial(kind: SpecialKind, x: number, y: number, size = BUBBLE_DIAMETER, alpha = 1): void {
    const ctx = this.ctx;
    const r = size / 2;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (kind === 'bomb') {
      const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.12, x, y, r);
      g.addColorStop(0, '#7c6bb2');
      g.addColorStop(0.55, '#2b1f4d');
      g.addColorStop(1, '#0f0920');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r * 0.95, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,186,96,0.9)';
      ctx.lineWidth = Math.max(2, r * 0.08);
      ctx.beginPath();
      ctx.arc(x, y, r * 0.95, 0, Math.PI * 2);
      ctx.stroke();
      // fuse and its spark
      ctx.strokeStyle = 'rgba(255,224,160,0.92)';
      ctx.lineWidth = Math.max(2, r * 0.09);
      ctx.beginPath();
      ctx.moveTo(x + r * 0.34, y - r * 0.76);
      ctx.quadraticCurveTo(x + r * 0.86, y - r * 1.02, x + r * 0.56, y - r * 1.4);
      ctx.stroke();
      const spark = 0.55 + 0.45 * Math.abs(Math.sin(this.time * 12));
      ctx.fillStyle = `rgba(255,214,120,${0.9 * spark})`;
      starPath(ctx, x + r * 0.56, y - r * 1.42, r * 0.3, 5);
      ctx.fill();
      // inner heat so the dark shell still reads as "explosive" at 45px
      const heat = ctx.createRadialGradient(x, y + r * 0.05, r * 0.05, x, y, r * 0.85);
      heat.addColorStop(0, `rgba(255,150,70,${0.34 * spark})`);
      heat.addColorStop(1, 'rgba(255,120,60,0)');
      ctx.fillStyle = heat;
      ctx.beginPath();
      ctx.arc(x, y, r * 0.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.30)';
      ctx.beginPath();
      ctx.ellipse(x - r * 0.32, y - r * 0.38, r * 0.32, r * 0.2, -0.6, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const tints = [COLORS.violet.tint, COLORS.red.tint, COLORS.gold.tint, COLORS.mint.tint, COLORS.sky.tint, COLORS.pink.tint];
      const slice = (Math.PI * 2) / tints.length;
      const spin = this.time * 0.8;
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, r * 0.94, 0, Math.PI * 2);
      ctx.clip();
      tints.forEach((tint, i) => {
        ctx.fillStyle = tint;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.arc(x, y, r * 0.94, -Math.PI / 2 + i * slice + spin, -Math.PI / 2 + (i + 1) * slice + spin);
        ctx.closePath();
        ctx.fill();
      });
      const gloss = ctx.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.1, x, y, r);
      gloss.addColorStop(0, 'rgba(255,255,255,0.75)');
      gloss.addColorStop(0.45, 'rgba(255,255,255,0.08)');
      gloss.addColorStop(1, 'rgba(10,4,26,0.35)');
      ctx.fillStyle = gloss;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      ctx.restore();
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = Math.max(2, r * 0.07);
      ctx.beginPath();
      ctx.arc(x, y, r * 0.94, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Paints one frame. */
  render(game: BubbleShooter, dt: number, lang: Lang): void {
    const ctx = this.ctx;
    const step = Math.min(0.05, dt);
    this.time += step;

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
    if (this.particles.length > 900) this.particles = this.particles.slice(-900);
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
    const shakeX = (Math.random() - 0.5) * this.shakeAmt;
    const shakeY = (Math.random() - 0.5) * this.shakeAmt;
    ctx.translate(shakeX, shakeY);

    this.drawBackground();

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
      ctx.fillStyle = `rgba(255,240,210,${this.flash * 0.35})`;
      ctx.fillRect(this.viewLeft - 40, -40, this.viewWidth + 80, this.worldH + 80);
    }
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
    const g = ctx.createLinearGradient(0, 0, 0, this.worldH);
    g.addColorStop(0, '#1d1338');
    g.addColorStop(0.55, '#140d29');
    g.addColorStop(1, '#0a0718');
    ctx.fillStyle = g;
    ctx.fillRect(left, -60, width, this.worldH + 120);

    const glow = ctx.createRadialGradient(BOARD_WIDTH / 2, this.worldH * 0.32, 40, BOARD_WIDTH / 2, this.worldH * 0.32, this.worldH * 0.62);
    glow.addColorStop(0, 'rgba(120,80,255,0.16)');
    glow.addColorStop(0.6, 'rgba(80,40,160,0.06)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(left, 0, width, this.worldH);

    for (const s of this.stars) {
      const tw = 0.35 + 0.65 * Math.abs(Math.sin(this.time * 0.9 + s.phase));
      ctx.globalAlpha = 0.5 * tw;
      ctx.fillStyle = '#ffeccd';
      ctx.beginPath();
      ctx.arc(s.x, 120 + s.y * (this.worldH - 260), s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  private drawCeiling(): void {
    const ctx = this.ctx;
    ctx.save();
    const grad = ctx.createLinearGradient(0, -6, 0, 34);
    grad.addColorStop(0, 'rgba(255,236,200,0.30)');
    grad.addColorStop(0.45, 'rgba(190,150,255,0.16)');
    grad.addColorStop(1, 'rgba(90,60,160,0.05)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, -6, BOARD_WIDTH, 40);
    ctx.strokeStyle = 'rgba(255,226,178,0.55)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 34);
    ctx.lineTo(BOARD_WIDTH, 34);
    ctx.stroke();
    // rivets on every column
    for (let col = 0; col < 8; col++) {
      const x = cellX(0, col);
      ctx.beginPath();
      ctx.fillStyle = 'rgba(255,235,200,0.5)';
      ctx.arc(x, 20, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawDeadline(game: BubbleShooter, pressure: number, lang: Lang): void {
    const ctx = this.ctx;
    const y = game.deadlineY;
    const pulse = pressure > 0.55 ? 0.45 + 0.35 * Math.abs(Math.sin(this.time * 4)) : 0.24;
    ctx.save();
    ctx.setLineDash([16, 14]);
    ctx.lineWidth = 3;
    ctx.strokeStyle = `rgba(255,96,130,${pulse})`;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(BOARD_WIDTH, y);
    ctx.stroke();
    ctx.restore();
    if (pressure > 0.72) {
      ctx.save();
      ctx.font = '700 24px "Trebuchet MS", system-ui, sans-serif';
      ctx.fillStyle = `rgba(255,140,160,${0.5 + 0.4 * Math.abs(Math.sin(this.time * 5))})`;
      ctx.textAlign = 'right';
      ctx.fillText(t(lang, 'danger'), BOARD_WIDTH - 18, y - 14);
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
      ctx.fillStyle = 'rgba(10,6,24,0.55)';
      ctx.beginPath();
      ctx.arc(x, y + 3, BUBBLE_RADIUS - 1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    for (const bubble of game.bubbles()) {
      this.drawSprite(bubble.color, cellX(bubble.row, bubble.col), cellY(bubble.row, game.topRow, game.ceilingY), BUBBLE_DIAMETER + 1);
    }
    // the rescue target wears a pulsing gold ring so it is never lost in the stack
    for (const bubble of game.bubbles()) {
      if (!bubble.treasure) continue;
      const x = cellX(bubble.row, bubble.col);
      const y = cellY(bubble.row, game.topRow, game.ceilingY);
      const pulse = 0.55 + 0.45 * Math.abs(Math.sin(this.time * 2.6));
      ctx.save();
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
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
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
      ctx.strokeStyle = '#fff3d6';
      ctx.lineWidth = 4.4;
      ctx.beginPath();
      ctx.arc(0, 0, 11, goingRight ? -1.0 : Math.PI - 1.0, goingRight ? 1.0 : Math.PI + 1.0);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,243,214,0.9)';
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

    // pedestal
    ctx.save();
    const baseY = this.worldH - 54;
    const grad = ctx.createLinearGradient(px - 110, baseY, px + 110, baseY + 60);
    grad.addColorStop(0, 'rgba(70,40,120,0.85)');
    grad.addColorStop(0.5, 'rgba(120,80,190,0.95)');
    grad.addColorStop(1, 'rgba(60,32,104,0.85)');
    ctx.fillStyle = grad;
    roundRect(ctx, px - 104, baseY, 208, 62, 24);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,214,150,0.35)';
    ctx.lineWidth = 2;
    roundRect(ctx, px - 104, baseY, 208, 62, 24);
    ctx.stroke();

    // barrel points where the cannon aims
    const angle = game.angle;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(angle);
    const barrel = ctx.createLinearGradient(0, -22, 0, 22);
    barrel.addColorStop(0, 'rgba(255,236,200,0.22)');
    barrel.addColorStop(0.5, 'rgba(190,160,255,0.30)');
    barrel.addColorStop(1, 'rgba(120,80,200,0.18)');
    ctx.fillStyle = barrel;
    roundRect(ctx, -20, -BUBBLE_RADIUS - 30, 40, BUBBLE_RADIUS + 30, 18);
    ctx.fill();
    ctx.restore();
    ctx.restore();

    // special gauge: a ring that fills as pops and combos land
    const ratio = game.chargeRatio;
    ctx.save();
    ctx.lineWidth = 7;
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.beginPath();
    ctx.arc(px, py, BUBBLE_RADIUS + 17, 0, Math.PI * 2);
    ctx.stroke();
    if (ratio > 0) {
      const armed = game.currentSpecial !== null;
      ctx.lineCap = 'round';
      ctx.strokeStyle = armed
        ? `rgba(190,240,255,${0.7 + 0.3 * Math.abs(Math.sin(this.time * 6))})`
        : 'rgba(150,238,255,0.8)';
      ctx.beginPath();
      ctx.arc(px, py, BUBBLE_RADIUS + 17, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
      ctx.stroke();
    }
    ctx.restore();

    // current bubble on the muzzle — a charged one wears its own art
    if (game.currentSpecial) {
      this.drawSpecial(game.currentSpecial, px, py, BUBBLE_DIAMETER * 1.04);
      ctx.save();
      ctx.font = '800 15px "Trebuchet MS", system-ui, sans-serif';
      ctx.textAlign = 'center';
      const label = game.currentSpecial === 'bomb' ? t(lang, 'specialBomb') : t(lang, 'specialRainbow');
      const ly = py - BUBBLE_RADIUS - 46;
      const width = ctx.measureText(label).width + 20;
      ctx.fillStyle = 'rgba(10,5,24,0.74)';
      roundRect(ctx, px - width / 2, ly - 15, width, 24, 12);
      ctx.fill();
      ctx.strokeStyle = game.currentSpecial === 'bomb' ? 'rgba(255,190,120,0.55)' : 'rgba(160,235,255,0.55)';
      ctx.lineWidth = 1.6;
      roundRect(ctx, px - width / 2, ly - 15, width, 24, 12);
      ctx.stroke();
      ctx.fillStyle = game.currentSpecial === 'bomb' ? '#ffd6a4' : '#c8f4ff';
      ctx.fillText(label, px, ly + 3);
      ctx.restore();
    } else {
      this.drawSprite(game.current, px, py, BUBBLE_DIAMETER * 1.02);
    }

    // next bubble + swap affordance
    const nx = game.nextX;
    const ny = py;
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.beginPath();
    ctx.arc(nx, ny, BUBBLE_RADIUS * 1.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    if (game.nextSpecial) this.drawSpecial(game.nextSpecial, nx, ny, BUBBLE_DIAMETER * 0.86, 0.92);
    else this.drawSprite(game.next, nx, ny, BUBBLE_DIAMETER * 0.8);
    ctx.font = '700 16px "Trebuchet MS", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,235,205,0.75)';
    ctx.textAlign = 'center';
    ctx.fillText(t(lang, 'next'), nx, ny - BUBBLE_RADIUS * 1.5);

    // swap badge, kept left of the next bubble and clear of the firing lane
    const bx = nx - 76;
    const by = ny;
    ctx.fillStyle = 'rgba(255,214,150,0.16)';
    ctx.beginPath();
    ctx.arc(bx, by, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,214,150,0.55)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(bx, by, 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#ffd9a1';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(bx, by, 12, -0.4, Math.PI - 0.9);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(bx, by, 12, Math.PI - 0.4, Math.PI * 2 - 0.9);
    ctx.stroke();
    ctx.fillStyle = '#ffd9a1';
    triangle(ctx, bx + 12, by - 6, 6, -Math.PI / 2);
    triangle(ctx, bx - 12, by + 6, 6, Math.PI / 2);
    ctx.font = '700 11px "Trebuchet MS", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,235,205,0.7)';
    ctx.fillText(t(lang, 'swap'), bx, by + 44);
    if (this.swapPulse > 0) {
      const k = this.swapPulse;
      ctx.strokeStyle = `rgba(255,226,170,${0.75 * k})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(bx, by, 26 + (1 - k) * 22, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * Komi and Momo watching from the side of the launcher.
   *
   * The two official glass-bubble faces sit beside the cannon instead of being
   * redrawn: same character, same art, but alive — they bob, look along the aim
   * line, blink (more often while the player is aiming), jump with hearts on a
   * big pop, and sweat when the stack comes down near the danger line.
   */
  private drawMascots(game: BubbleShooter, pressure: number): void {
    const baseY = this.worldH - 52;
    const joyful = this.joy > 0;
    const tense = pressure > 0.58 && !joyful;
    if (joyful && this.time - this.lastHeart > 0.24) {
      this.lastHeart = this.time;
      this.hearts(152, baseY - 96, 2);
      this.hearts(236, baseY - 84, 2);
    }
    this.drawMascot('pink', 128, baseY, 80, 0.0, game.angle, joyful, tense);
    this.drawMascot('mint', 236, baseY, 66, 1.9, game.angle, joyful, tense);
  }

  private drawMascot(
    id: ColorId,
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
    const blinkPeriod = this.aiming ? 1.5 : 2.9;
    const blinking = ((t + phase * 0.7) % blinkPeriod) < 0.11;
    const hop = joyful
      ? -Math.abs(Math.sin((1.25 - this.joy) * Math.PI * 2.4)) * (5 + 5 * this.joyPower)
      : 0;
    const bob = Math.sin(t * 2.1 + phase) * 2.4;
    const tremble = tense ? Math.sin(t * 46 + phase) * 2.4 : 0;
    const look = Math.sin(angle) * 4.5;
    const x = x0 + tremble + look;
    const y = baseY - size * 0.46 + bob + hop;
    const squash = joyful ? 1 + 0.07 * Math.sin((1.25 - this.joy) * Math.PI * 2.4) : 1;

    // A little glowing pad so the pair read as two characters standing at the
    // cannon, not as bubbles that dropped out of the board.
    ctx.save();
    ctx.translate(x, baseY + 4);
    const pad = ctx.createRadialGradient(0, 0, 2, 0, 0, size * 0.42);
    pad.addColorStop(0, tense ? 'rgba(255,140,150,0.42)' : 'rgba(190,160,255,0.42)');
    pad.addColorStop(1, 'rgba(120,90,200,0)');
    ctx.fillStyle = pad;
    ctx.beginPath();
    ctx.ellipse(0, 0, size * 0.42, size * 0.15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(x, y);
    // squash keeps the bottom on the floor: scale around the lower edge
    ctx.translate(0, size * 0.46);
    ctx.scale(1 / squash, squash);
    ctx.translate(0, -size * 0.46);

    ctx.fillStyle = 'rgba(4,2,12,0.32)';
    ctx.beginPath();
    ctx.ellipse(0, size * 0.49, size * 0.32, size * 0.07, 0, 0, Math.PI * 2);
    ctx.fill();

    this.drawSprite(id, 0, 0, size);

    const eyes: Array<[number, number]> =
      id === 'pink'
        ? [[0.388, 0.474]]
        : [
            [0.39, 0.495],
            [0.604, 0.49],
          ];
    if (blinking || joyful || tense) {
      const fur = id === 'pink' ? 'rgba(246,226,198,0.98)' : 'rgba(247,242,234,0.98)';
      const ink = id === 'pink' ? '#5f4029' : '#1c1418';
      for (const [ex, ey] of eyes) {
        if (tense) continue;
        const cx = (ex - 0.5) * size;
        const cy = (ey - 0.5) * size;
        ctx.fillStyle = fur;
        ctx.beginPath();
        ctx.ellipse(cx, cy, size * 0.068, size * 0.058, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = ink;
        ctx.lineWidth = size * 0.017;
        ctx.lineCap = 'round';
        ctx.beginPath();
        if (joyful) ctx.arc(cx, cy + size * 0.014, size * 0.045, Math.PI * 1.12, Math.PI * 1.88);
        else ctx.arc(cx, cy - size * 0.004, size * 0.045, Math.PI * 0.14, Math.PI * 0.86);
        ctx.stroke();
      }
    }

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
    for (const b of this.banners) {
      const elapsed = b.max - b.life;
      const pop = Math.min(1, elapsed / 0.13);
      const wobble = pop >= 1 ? 0.05 * Math.sin((elapsed - 0.13) * 17) * Math.exp(-(elapsed - 0.13) * 5) : 0;
      const scale = 0.42 + 0.68 * pop + wobble;
      const alpha = Math.min(1, elapsed / 0.07) * Math.min(1, b.life / 0.24);
      const y = this.worldH * 0.4 - elapsed * 30;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(BOARD_WIDTH / 2, y);
      ctx.scale(scale, scale);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${b.size}px "Trebuchet MS", system-ui, sans-serif`;
      ctx.lineWidth = b.size * 0.2;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(10,4,22,0.7)';
      ctx.strokeText(b.text, 0, 0);
      const glow = ctx.createLinearGradient(0, -b.size * 0.55, 0, b.size * 0.55);
      glow.addColorStop(0, '#ffffff');
      glow.addColorStop(0.5, b.color);
      glow.addColorStop(1, b.color);
      ctx.fillStyle = glow;
      ctx.fillText(b.text, 0, 0);
      ctx.restore();
    }
  }

  private drawFlying(game: BubbleShooter): void {
    const pos = game.position();
    if (!pos || !game.flying) return;
    const color = game.flying.color;
    const special = game.flying.special;
    for (let i = 3; i >= 1; i--) {
      const back = pointAlong(game, i * 16);
      if (!back) continue;
      if (special) this.drawSpecial(special, back.x, back.y, BUBBLE_DIAMETER * (1 - i * 0.06), 0.16 * (4 - i));
      else this.drawSprite(color, back.x, back.y, BUBBLE_DIAMETER * (1 - i * 0.06), 0.16 * (4 - i));
    }
    if (special) this.drawSpecial(special, pos.x, pos.y, BUBBLE_DIAMETER);
    else this.drawSprite(color, pos.x, pos.y, BUBBLE_DIAMETER);
  }

  private drawFalling(game: BubbleShooter): void {
    for (const f of game.falling) {
      const alpha = Math.min(1, f.life / 0.7);
      this.drawSprite(f.color, f.x, f.y, BUBBLE_DIAMETER * (0.9 + 0.1 * (1 - f.life / 2.4)), alpha, f.rot);
    }
  }

  private drawParticles(): void {
    const ctx = this.ctx;
    for (const p of this.particles) {
      const k = Math.max(0, p.life / p.max);
      if (p.ring) {
        ctx.globalAlpha = 0.5 * k;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 6 * k + 1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1.5 - k * 1.1), 0, Math.PI * 2);
        ctx.stroke();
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
      ctx.globalAlpha = Math.min(1, k * 1.6);
      ctx.font = `800 ${p.size}px "Trebuchet MS", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 6;
      ctx.strokeStyle = 'rgba(8,4,20,0.55)';
      ctx.strokeText(p.text, p.x, p.y);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, p.y);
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

function triangle(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, dir: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(dir);
  ctx.beginPath();
  ctx.moveTo(0, -size);
  ctx.lineTo(size * 0.72, size * 0.6);
  ctx.lineTo(-size * 0.72, size * 0.6);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
