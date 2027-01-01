/**
 * Canvas UI — the whole visible interface of KOMI & MOMO BUBBLE SHOOTER.
 *
 * No HTML: the HUD, every button, the menu, the pause / clear / game-over
 * panels, the 2-second mission banner and the toast are all drawn into the same
 * <canvas> as the board ("HTML 금지 · No HTML UI"). Taps are resolved against
 * the rectangles and circles registered while drawing, and every button runs
 * a spring so a press squashes and bounces back like a physical arcade key.
 *
 * All motion here is eased (no linear easing anywhere): springs, ease-out,
 * ease-out-back and staggered entrances. The renderer calls draw() at the end
 * of each frame, after the board and the vignette.
 */

import { BOMB_PRICE, RAINBOW_PRICE, type CharId } from './core/config';
import type { MissionKind } from './core/missions';
import { UNLOCKS } from './core/unlocks';
import type { ColorId, SpecialKind } from './core/types';
import { continueTail, t } from './i18n';
import { LUXE } from './luxe';
import { drawBombOrb, drawRainbowOrb } from './specialArt';
import { drawLaunchDock } from './cannon';

/** World units reserved at the top of the canvas for the in-game HUD rail. */
export const HUD_H = 136;

const TAU = Math.PI * 2;
const FONT =
  '"Trebuchet MS", "Segoe UI", system-ui, -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif';

export type Screen = 'menu' | 'game' | 'pause' | 'over' | 'clear';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface UiMission {
  kind: MissionKind;
  label: string;
  have: number;
  goal: number;
  ratio: number;
  done: boolean;
}

export interface UiClear {
  level: number;
  final: boolean;
  title: string;
  grand: boolean;
  stageLine: string;
  reason: string;
  shotBonus: string;
  body: string;
  gauge: string;
  score: string;
  bonus: string;
  starTotal: string;
  stars: number;
  reward: string[];
  nextLabel: string;
  /** Character just unlocked by clearing this stage (the "keep playing" reward). */
  unlockedChar: { char: CharId; name: string } | null;
  /** The next character still ahead, teased as "NEXT: …". */
  nextUnlock: { stage: number; char: CharId; name: string } | null;
}

export interface UiOver {
  score: string;
  stageLine: string;
  record: boolean;
}

/** Everything the canvas UI needs to paint one frame. Built in app.ts. */
export interface UiState {
  screen: Screen;
  lang: 'en' | 'ko';
  level: number;
  totalStages: number;
  stageName: string;
  mission: UiMission | null;
  score: number;
  parLeft: number;
  dropEvery: number;
  shotsUntilRow: number;
  coins: number;
  bomb: number;
  rainbow: number;
  totalStars: number;
  best: number;
  stamps: number;
  stars: number[];
  /** Character ids unlocked so far (the collection peek on the menu). */
  unlocked: CharId[];
  canContinue: boolean;
  continueStage: number;
  charged: SpecialKind | null;
  canBomb: boolean;
  canRainbow: boolean;
  sfx: boolean;
  bgm: boolean;
  clear: UiClear | null;
  over: UiOver | null;
  banner: { title: string; body: string } | null;
  toast: { text: string; left: number } | null;
}

/* ------------------------------------------------------------------ easing */

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const easeOutCubic = (x: number): number => 1 - Math.pow(1 - clamp01(x), 3);
export const easeInCubic = (x: number): number => Math.pow(clamp01(x), 3);
export const easeInOutCubic = (x: number): number => {
  const v = clamp01(x);
  return v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2;
};
export const easeOutQuint = (x: number): number => 1 - Math.pow(1 - clamp01(x), 5);
export const easeOutBack = (x: number, c1 = 1.70158): number => {
  const v = clamp01(x);
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(v - 1, 3) + c1 * Math.pow(v - 1, 2);
};

/** A damped spring: the press squash and bounce-back of every canvas button. */
export class Spring {
  value = 1;
  target = 1;
  vel = 0;
  constructor(
    private stiffness = 560,
    private damping = 24,
  ) {}
  set(target: number): void {
    this.target = target;
  }
  kick(vel: number): void {
    this.vel += vel;
  }
  update(dt: number): void {
    const s = Math.min(0.05, Math.max(0, dt));
    for (let i = 0; i < 2; i++) {
      const a = (this.target - this.value) * this.stiffness - this.vel * this.damping;
      this.vel += a * (s / 2);
      this.value += this.vel * (s / 2);
    }
    // keep the value sane if a frame hitch ever feeds a huge step
    if (this.value < 0.5) {
      this.value = 0.5;
      this.vel = 0;
    } else if (this.value > 1.3) {
      this.value = 1.3;
      this.vel = 0;
    }
  }
}

/* ------------------------------------------------------------------- palette */

// Midnight Purple + Champagne Gold — deep velvet glass, ivory-cream labels and
// brushed champagne-gold numbers and accents.
const C = {
  text: LUXE.ivory,
  muted: LUXE.ivoryMuted,
  gold1: LUXE.goldLight,
  gold2: LUXE.gold,
  gold3: LUXE.goldDeep,
  goldDeep: LUXE.goldDark,
  pink: '#F7DCE6',
  mint: LUXE.goldLight,
  sky: '#E6DDF6',
  red: LUXE.roseCoral,
  ink: LUXE.plumInk,
};

interface Hit {
  id: string;
  kind: 'rect' | 'circle';
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
}

export interface SpriteBank {
  char(id: CharId): HTMLImageElement | undefined;
  bubble(id: ColorId): HTMLImageElement | undefined;
}

interface ButtonOpts {
  style: 'primary' | 'ghost' | 'chip';
  label?: string;
  size?: number;
  icon?: (ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number) => void;
  dim?: boolean;
  radius?: number;
  glow?: boolean;
  sub?: string;
  spacing?: number;
  /** A smaller trailing note on the same line, e.g. "(10탄)" after "이어서 하기". */
  tail?: string;
}

export class CanvasUi {
  hits: Hit[] = [];
  onTap?: (pitch: number) => void;
  onStamp?: (index: number) => void;
  onSwapPulse?: () => void;

  private sprites: SpriteBank | null = null;
  private springs = new Map<string, Spring>();
  private pressed: string | null = null;
  private time = 0;
  private enterT = 0;
  private lastKey = '';
  private safeTop = 0;
  private landscape = false;
  private ratioSmooth = 0;
  private ratioKey = '';
  private stampedCount = 0;
  private kickT = 99;
  private toastKey = '';
  private toastT = 0;
  private swapPulseT = 99;
  /** CSS pixels per world unit (the renderer sets this on resize) — the HTML promo row is sized in CSS px. */
  private cssScale = 0.5;
  /** Centre of the title footer's HTML promo link row in canvas-world units; null off the menu. */
  promoAnchor: { x: number; y: number } | null = null;
  /** The "도감 · 상점" bottom sheet (menu only): open flag + slide-in progress. */
  private albumOpenFlag = false;
  private sheetT = 0;

  attach(bank: SpriteBank): void {
    this.sprites = bank;
  }

  setCssScale(cssPxPerWorld: number): void {
    this.cssScale = cssPxPerWorld > 0 ? cssPxPerWorld : 0.5;
  }

  setSafeTop(worldUnits: number): void {
    this.safeTop = Math.max(0, worldUnits);
  }

  setLandscape(on: boolean): void {
    this.landscape = on;
  }

  /** True while the title screen's "도감 · 상점" sheet is open. */
  get albumOpen(): boolean {
    return this.albumOpenFlag;
  }

  openAlbum(): void {
    if (!this.albumOpenFlag) {
      this.albumOpenFlag = true;
      this.sheetT = 0;
    }
  }

  closeAlbum(): void {
    this.albumOpenFlag = false;
    this.sheetT = 0;
  }

  /* --------------------------------------------------------------- pointer */

  private spring(id: string): Spring {
    let s = this.springs.get(id);
    if (!s) {
      s = new Spring(id === 'primary' ? 620 : 560, id === 'primary' ? 22 : 25);
      this.springs.set(id, s);
    }
    return s;
  }

  /** Current press scale of a button (1 = resting, <1 = squashed). */
  pressScale(id: string): number {
    return this.springs.get(id)?.value ?? 1;
  }

  pulseSwap(): void {
    this.swapPulseT = 0;
  }

  private hitAt(x: number, y: number): string | null {
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const h = this.hits[i];
      if (h.kind === 'rect') {
        if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h.id;
      } else if (Math.hypot(x - h.x, y - h.y) <= h.r) {
        return h.id;
      }
    }
    return null;
  }

  private tapPitch(id: string): number {
    switch (id) {
      case 'play':
      case 'nextStage':
        return 2;
      case 'bomb':
        return -1;
      case 'rainbow':
        return 1;
      case 'swap':
        return 3;
      case 'buyBomb':
      case 'buyRainbow':
        return 0;
      default:
        return -2;
    }
  }

  pointerDown(x: number, y: number): string | null {
    const id = this.hitAt(x, y);
    if (!id) return null;
    this.pressed = id;
    const s = this.spring(id);
    s.set(0.86);
    s.kick(-2.2);
    this.onTap?.(this.tapPitch(id));
    return id;
  }

  pointerMove(x: number, y: number): void {
    if (!this.pressed) return;
    const s = this.spring(this.pressed);
    s.set(this.hitAt(x, y) === this.pressed ? 0.86 : 1);
  }

  pointerUp(x: number, y: number): string | null {
    const id = this.pressed;
    this.pressed = null;
    if (!id) return null;
    const s = this.spring(id);
    s.set(1);
    if (this.hitAt(x, y) !== id) return null;
    s.kick(3.4);
    return id;
  }

  pointerCancel(): void {
    if (this.pressed) this.spring(this.pressed).set(1);
    this.pressed = null;
  }

  /* --------------------------------------------------------------- drawing */

  draw(ctx: CanvasRenderingContext2D, s: UiState, dt: number, worldH: number): void {
    const step = Math.min(0.05, Math.max(0, dt));
    this.time += step;

    const key =
      s.screen === 'clear'
        ? `clear:${s.clear?.level ?? 0}:${s.clear?.final ? 'f' : 'n'}`
        : s.screen === 'over'
          ? `over:${s.over?.score ?? ''}`
          : s.screen;
    if (key !== this.lastKey) {
      this.lastKey = key;
      this.enterT = 0;
      this.stampedCount = 0;
      this.kickT = 99;
      this.albumOpenFlag = false;
      this.sheetT = 0;
    }
    if (this.albumOpenFlag) this.sheetT = Math.min(1, this.sheetT + step / 0.2);
    this.enterT += step;
    this.kickT += step;
    this.swapPulseT += step;
    for (const sp of this.springs.values()) sp.update(step);
    if (this.ratioKey !== `${s.level}:${s.mission?.goal ?? 0}`) {
      this.ratioKey = `${s.level}:${s.mission?.goal ?? 0}`;
      this.ratioSmooth = s.mission?.ratio ?? 0;
    } else {
      const target = s.mission?.ratio ?? 0;
      this.ratioSmooth += (target - this.ratioSmooth) * (1 - Math.exp(-10 * step));
    }

    this.hits = [];
    this.promoAnchor = null;
    ctx.save();
    ctx.textBaseline = 'middle';

    switch (s.screen) {
      case 'menu':
        this.drawMenu(ctx, s, worldH);
        break;
      case 'game':
      case 'pause':
      case 'over':
      case 'clear':
        this.drawHud(ctx, s, step);
        this.drawFieldButtons(ctx, s, worldH);
        if (s.banner) this.drawBeatBanner(ctx, s, worldH);
        if (s.toast) this.drawToast(ctx, s, worldH);
        if (s.screen === 'pause') this.drawPause(ctx, s, worldH);
        else if (s.screen === 'over') this.drawOver(ctx, s, worldH);
        else if (s.screen === 'clear') this.drawClear(ctx, s, worldH);
        break;
    }
    if (this.landscape) this.drawRotate(ctx, s, worldH);

    ctx.restore();
  }

  /* ---------------------------------------------------------------- helpers */

  private num(v: number): string {
    return Math.floor(v).toLocaleString();
  }

  private measure(ctx: CanvasRenderingContext2D, text: string, size: number, weight: number): number {
    ctx.save();
    ctx.font = `${weight} ${size}px ${FONT}`;
    const w = ctx.measureText(text).width;
    ctx.restore();
    return w;
  }

  private fit(ctx: CanvasRenderingContext2D, text: string, maxW: number, size: number, weight: number): string {
    if (this.measure(ctx, text, size, weight) <= maxW) return text;
    let out = text;
    while (out.length > 1 && this.measure(ctx, `${out}…`, size, weight) > maxW) out = out.slice(0, -1);
    return `${out}…`;
  }

  private wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number, size: number, weight: number): string[] {
    ctx.save();
    ctx.font = `${weight} ${size}px ${FONT}`;
    const tokens: string[] = [];
    let buf = '';
    for (const ch of text) {
      if (/[\u3000-\u9fff\uac00-\ud7af]/.test(ch) || /\s/.test(ch)) {
        if (buf) {
          tokens.push(buf);
          buf = '';
        }
        tokens.push(ch);
      } else {
        buf += ch;
      }
    }
    if (buf) tokens.push(buf);
    const out: string[] = [];
    let line = '';
    for (const tk of tokens) {
      const cand = line + tk;
      if (ctx.measureText(cand).width > maxW && line.trim().length > 0) {
        out.push(line.trimEnd());
        line = tk.trimStart();
      } else {
        line = cand;
      }
    }
    if (line.trim().length) out.push(line.trimEnd());
    ctx.restore();
    return out.length ? out : [''];
  }

  private label(
    ctx: CanvasRenderingContext2D,
    str: string,
    x: number,
    y: number,
    size: number,
    weight: number,
    color: string,
    align: CanvasTextAlign = 'left',
    alpha = 1,
    stroke?: string,
  ): void {
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    if (stroke) {
      ctx.lineWidth = Math.max(3, size * 0.16);
      ctx.lineJoin = 'round';
      ctx.strokeStyle = stroke;
      ctx.strokeText(str, x, y);
    }
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
    ctx.restore();
  }

  /** Brushed champagne-gold text: ivory highlight → champagne → deep gold. */
  private goldLabel(
    ctx: CanvasRenderingContext2D,
    str: string,
    x: number,
    y: number,
    size: number,
    weight: number,
    align: CanvasTextAlign = 'left',
    alpha = 1,
    from = LUXE.sheen,
    to = LUXE.goldMid,
  ): void {
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    const g = ctx.createLinearGradient(0, y - size * 0.56, 0, y + size * 0.56);
    g.addColorStop(0, from);
    g.addColorStop(0.5, LUXE.goldLight);
    g.addColorStop(1, to);
    ctx.shadowColor = 'rgba(2, 1, 8, 0.62)';
    ctx.shadowBlur = Math.max(3, size * 0.2);
    ctx.shadowOffsetY = Math.max(1.5, size * 0.09);
    ctx.fillStyle = g;
    ctx.fillText(str, x, y);
    ctx.restore();
  }

  /** Letter-spaced centred text (canvas letterSpacing is not everywhere yet). */
  private spaced(
    ctx: CanvasRenderingContext2D,
    str: string,
    cx: number,
    y: number,
    size: number,
    weight: number,
    color: string,
    spacing: number,
    alpha = 1,
    fromLeft = false,
  ): void {
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    let total = 0;
    for (const ch of str) total += ctx.measureText(ch).width + spacing;
    total -= spacing;
    let x = fromLeft ? cx : cx - total / 2;
    ctx.fillStyle = color;
    for (const ch of str) {
      ctx.fillText(ch, x, y);
      x += ctx.measureText(ch).width + spacing;
    }
    ctx.restore();
  }

  private chip(
    ctx: CanvasRenderingContext2D,
    r: Rect,
    radius: number,
    fill = 'rgba(22, 14, 42, 0.78)',
    border = 'rgba(230, 197, 126, 0.40)',
  ): void {
    // delicate drop shadow
    ctx.save();
    ctx.shadowColor = 'rgba(2, 1, 8, 0.5)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 4;
    roundRect(ctx, r.x, r.y, r.w, r.h, radius);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.restore();

    // inner specular sheen across the top, deep velvet foot at the bottom
    ctx.save();
    roundRect(ctx, r.x, r.y, r.w, r.h, radius);
    ctx.clip();
    const hi = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
    hi.addColorStop(0, 'rgba(255, 250, 235, 0.13)');
    hi.addColorStop(0.34, 'rgba(255, 250, 235, 0.035)');
    hi.addColorStop(0.62, 'rgba(0, 0, 0, 0)');
    hi.addColorStop(1, 'rgba(0, 0, 0, 0.20)');
    ctx.fillStyle = hi;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.restore();

    // crisp 1px champagne-gold hairline + faint inner ring
    ctx.save();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = border;
    roundRect(ctx, r.x + 0.6, r.y + 0.6, r.w - 1.2, r.h - 1.2, Math.max(0, radius - 0.6));
    ctx.stroke();
    if (r.h >= 30) {
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(251, 240, 210, 0.07)';
      roundRect(ctx, r.x + 3.6, r.y + 3.6, r.w - 7.2, r.h - 7.2, Math.max(0, radius - 3.6));
      ctx.stroke();
    }
    ctx.restore();
  }

  private panel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, grand = false): void {
    ctx.save();
    ctx.shadowColor = 'rgba(2, 1, 8, 0.68)';
    ctx.shadowBlur = 44;
    ctx.shadowOffsetY = 20;
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    if (grand) {
      g.addColorStop(0, 'rgba(72, 48, 26, 0.97)');
      g.addColorStop(0.35, 'rgba(44, 26, 40, 0.975)');
      g.addColorStop(1, 'rgba(16, 10, 34, 0.985)');
    } else {
      g.addColorStop(0, 'rgba(38, 24, 74, 0.965)');
      g.addColorStop(0.45, 'rgba(24, 15, 50, 0.97)');
      g.addColorStop(1, 'rgba(11, 7, 26, 0.98)');
    }
    roundRect(ctx, x, y, w, h, 32);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.restore();
    // champagne hairline rim + inner inlay + top specular sheen
    ctx.save();
    roundRect(ctx, x + 0.7, y + 0.7, w - 1.4, h - 1.4, 31.3);
    ctx.lineWidth = 1.5;
    const rim = ctx.createLinearGradient(0, y, 0, y + h);
    rim.addColorStop(0, grand ? 'rgba(251, 240, 210, 0.9)' : 'rgba(243, 213, 142, 0.72)');
    rim.addColorStop(0.5, 'rgba(230, 197, 126, 0.38)');
    rim.addColorStop(1, 'rgba(196, 155, 85, 0.42)');
    ctx.strokeStyle = rim;
    ctx.stroke();
    roundRect(ctx, x + 5, y + 5, w - 10, h - 10, 27.5);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(251, 240, 210, 0.08)';
    ctx.stroke();
    const hi = ctx.createLinearGradient(0, y, 0, y + 72);
    hi.addColorStop(0, 'rgba(255, 250, 235, 0.12)');
    hi.addColorStop(1, 'rgba(255, 250, 235, 0)');
    roundRect(ctx, x + 7, y + 7, w - 14, 62, 27);
    ctx.fillStyle = hi;
    ctx.fill();
    ctx.restore();
  }

  private scrim(ctx: CanvasRenderingContext2D, H: number, a: number): void {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, `rgba(10, 5, 24, ${Math.min(0.97, a + 0.08)})`);
    g.addColorStop(0.5, `rgba(8, 4, 18, ${a})`);
    g.addColorStop(1, `rgba(4, 2, 10, ${Math.min(0.97, a + 0.08)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 720, H);
  }

  private char(ctx: CanvasRenderingContext2D, id: CharId, x: number, y: number, size: number, alpha = 1): void {
    const img = this.sprites?.char(id);
    ctx.save();
    ctx.globalAlpha *= alpha;
    if (img && img.complete && img.naturalWidth > 0) {
      ctx.drawImage(img, x - size / 2, y - size / 2, size, size);
    } else {
      ctx.fillStyle = '#3a2a66';
      ctx.beginPath();
      ctx.arc(x, y, size * 0.46, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  private bubbleImg(ctx: CanvasRenderingContext2D, id: ColorId, x: number, y: number, size: number, alpha = 1): void {
    const img = this.sprites?.bubble(id);
    ctx.save();
    ctx.globalAlpha *= alpha;
    if (img && img.complete && img.naturalWidth > 0) {
      ctx.drawImage(img, x - size / 2, y - size / 2, size, size);
    } else {
      ctx.fillStyle = '#4a3a80';
      ctx.beginPath();
      ctx.arc(x, y, size * 0.45, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  /* ------------------------------------------------------------------ icons */

  private iconCoin(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
    ctx.save();
    const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.12, x, y, r);
    g.addColorStop(0, '#fff6d2');
    g.addColorStop(0.55, '#f6c667');
    g.addColorStop(1, '#c98f2c');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(122,77,12,0.8)';
    ctx.lineWidth = Math.max(1.6, r * 0.15);
    ctx.beginPath();
    ctx.arc(x, y, r * 0.74, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = 'rgba(122,77,12,0.85)';
    starPath(ctx, x, y, r * 0.42, 5);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.beginPath();
    ctx.ellipse(x - r * 0.34, y - r * 0.36, r * 0.26, r * 0.15, -0.6, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  private iconStar(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill = '#F3D58E', glow = false): void {
    ctx.save();
    if (glow) {
      ctx.shadowColor = 'rgba(243, 213, 142, 0.85)';
      ctx.shadowBlur = r * 1.6;
    }
    const g = ctx.createLinearGradient(x, y - r, x, y + r);
    g.addColorStop(0, '#FDF5DC');
    g.addColorStop(0.5, fill);
    g.addColorStop(1, '#B4883F');
    ctx.fillStyle = g;
    starPath(ctx, x, y + r * 0.06, r, 5);
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, r * 0.14);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(104, 72, 22, 0.75)';
    ctx.stroke();
    ctx.restore();
  }

  private iconPause(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
    ctx.save();
    ctx.fillStyle = color;
    roundRect(ctx, x - r * 0.52, y - r * 0.62, r * 0.38, r * 1.24, r * 0.14);
    ctx.fill();
    roundRect(ctx, x + r * 0.14, y - r * 0.62, r * 0.38, r * 1.24, r * 0.14);
    ctx.fill();
    ctx.restore();
  }

  private iconSound(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, on: boolean): void {
    ctx.save();
    ctx.fillStyle = on ? C.gold1 : 'rgba(251, 246, 236, 0.45)';
    ctx.strokeStyle = on ? C.gold1 : 'rgba(251, 246, 236, 0.45)';
    ctx.lineWidth = Math.max(2, r * 0.16);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x - r * 0.85, y - r * 0.28);
    ctx.lineTo(x - r * 0.42, y - r * 0.28);
    ctx.lineTo(x + r * 0.08, y - r * 0.72);
    ctx.lineTo(x + r * 0.08, y + r * 0.72);
    ctx.lineTo(x - r * 0.42, y + r * 0.28);
    ctx.lineTo(x - r * 0.85, y + r * 0.28);
    ctx.closePath();
    ctx.fill();
    if (on) {
      ctx.beginPath();
      ctx.arc(x + r * 0.16, y, r * 0.42, -0.85, 0.85);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x + r * 0.16, y, r * 0.78, -0.85, 0.85);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(x + r * 0.34, y - r * 0.34);
      ctx.lineTo(x + r * 0.92, y + r * 0.34);
      ctx.moveTo(x + r * 0.92, y - r * 0.34);
      ctx.lineTo(x + r * 0.34, y + r * 0.34);
      ctx.stroke();
    }
    ctx.restore();
  }

  private iconDrop(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
    ctx.save();
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, r * 0.2);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // little row of three bubbles above a chevron pointing down
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.arc(x + i * r * 0.52, y - r * 0.5, r * 0.2, 0, TAU);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(x - r * 0.6, y + r * 0.05);
    ctx.lineTo(x, y + r * 0.66);
    ctx.lineTo(x + r * 0.6, y + r * 0.05);
    ctx.stroke();
    ctx.restore();
  }

  private iconMission(ctx: CanvasRenderingContext2D, kind: MissionKind, x: number, y: number, r: number, color: string): void {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = Math.max(2, r * 0.22);
    ctx.lineCap = 'round';
    if (kind === 'target') {
      ctx.beginPath();
      ctx.arc(x, y, r * 0.9, 0, TAU);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, r * 0.36, 0, TAU);
      ctx.fill();
    } else if (kind === 'pop') {
      ctx.beginPath();
      ctx.arc(x, y, r * 0.62, 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, r * 0.95, 0, TAU);
      ctx.stroke();
    } else if (kind === 'rescue') {
      starPath(ctx, x, y, r, 5);
      ctx.fill();
    } else {
      ctx.setLineDash([r * 0.4, r * 0.32]);
      ctx.beginPath();
      ctx.arc(x, y, r * 0.88, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(x, y, r * 0.3, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  private iconSwap(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = Math.max(2.4, r * 0.2);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(x, y, r * 0.62, -0.35, Math.PI - 0.75);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, r * 0.62, Math.PI - 0.35, TAU - 0.75);
    ctx.stroke();
    tri(ctx, x + r * 0.62, y - r * 0.32, r * 0.34, -Math.PI / 2);
    tri(ctx, x - r * 0.62, y + r * 0.32, r * 0.34, Math.PI / 2);
    ctx.restore();
  }

  /* --------------------------------------------------------------- buttons */

  private button(ctx: CanvasRenderingContext2D, id: string, r: Rect, o: ButtonOpts): void {
    this.hits.push({ id, kind: 'rect', x: r.x, y: r.y, w: r.w, h: r.h, r: 0 });
    const sp = this.spring(id);
    const sc = sp.value;
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    const radius = o.radius ?? Math.min(26, r.h / 2);
    const pressed = this.pressed === id;
    const dim = o.dim === true;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(sc, sc);
    ctx.translate(-cx, -cy);
    ctx.globalAlpha *= dim ? 0.45 : 1;

    if (o.style === 'primary') {
      // ---- satin champagne-gold button ----
      const lift = pressed ? 2 : 6;
      // warm skirt + soft drop shadow
      ctx.save();
      ctx.shadowColor = 'rgba(2, 1, 8, 0.6)';
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 14;
      roundRect(ctx, r.x, r.y + lift, r.w, r.h, radius);
      const skirt = ctx.createLinearGradient(0, r.y + lift, 0, r.y + lift + r.h);
      skirt.addColorStop(0, '#9A7433');
      skirt.addColorStop(1, '#6B4B1E');
      ctx.fillStyle = skirt;
      ctx.fill();
      ctx.restore();

      // satin face
      const g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
      g.addColorStop(0, '#FDF3D6');
      g.addColorStop(0.22, '#F3D58E');
      g.addColorStop(0.55, '#E0BA6C');
      g.addColorStop(0.86, '#C49B55');
      g.addColorStop(1, '#B3883F');
      roundRect(ctx, r.x, r.y, r.w, r.h, radius);
      ctx.fillStyle = g;
      ctx.fill();

      // diagonal satin sheen + soft foot shade
      ctx.save();
      roundRect(ctx, r.x, r.y, r.w, r.h, radius);
      ctx.clip();
      const sheen = ctx.createLinearGradient(r.x, r.y, r.x + r.w * 0.72, r.y + r.h);
      sheen.addColorStop(0, 'rgba(255, 253, 244, 0.34)');
      sheen.addColorStop(0.3, 'rgba(255, 253, 244, 0.06)');
      sheen.addColorStop(0.55, 'rgba(255, 253, 244, 0)');
      sheen.addColorStop(0.82, 'rgba(90, 58, 18, 0.10)');
      sheen.addColorStop(1, 'rgba(90, 58, 18, 0.24)');
      ctx.fillStyle = sheen;
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.restore();

      // refined top highlight rim
      ctx.save();
      ctx.lineCap = 'round';
      ctx.beginPath();
      const inset = 5;
      ctx.moveTo(r.x + radius, r.y + inset);
      ctx.lineTo(r.x + r.w - radius, r.y + inset);
      ctx.quadraticCurveTo(r.x + r.w - inset, r.y + inset, r.x + r.w - inset, r.y + radius);
      ctx.strokeStyle = 'rgba(255, 253, 244, 0.82)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();

      // outer hairline + bottom inner bevel
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = 'rgba(255, 250, 230, 0.68)';
      roundRect(ctx, r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1, radius);
      ctx.stroke();
      ctx.lineWidth = 1.1;
      ctx.strokeStyle = 'rgba(90, 58, 18, 0.28)';
      roundRect(ctx, r.x + 2.5, r.y + 2.5, r.w - 5, r.h - 5, Math.max(0, radius - 2.5));
      ctx.stroke();
    } else if (o.style === 'ghost') {
      // ---- velvet plum-glass button with a hairline champagne-gold ring ----
      const lift = pressed ? 1.5 : 4;
      ctx.save();
      ctx.shadowColor = 'rgba(2, 1, 8, 0.52)';
      ctx.shadowBlur = 16;
      ctx.shadowOffsetY = 8;
      roundRect(ctx, r.x, r.y + lift, r.w, r.h, radius);
      ctx.fillStyle = '#0D0820';
      ctx.fill();
      ctx.restore();
      const g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
      g.addColorStop(0, 'rgba(48, 31, 90, 0.94)');
      g.addColorStop(0.5, 'rgba(30, 19, 62, 0.95)');
      g.addColorStop(1, 'rgba(18, 11, 40, 0.96)');
      roundRect(ctx, r.x, r.y, r.w, r.h, radius);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.save();
      roundRect(ctx, r.x, r.y, r.w, r.h, radius);
      ctx.clip();
      const hi = ctx.createLinearGradient(0, r.y, 0, r.y + r.h * 0.5);
      hi.addColorStop(0, 'rgba(251, 240, 210, 0.16)');
      hi.addColorStop(1, 'rgba(251, 240, 210, 0)');
      roundRect(ctx, r.x + 4, r.y + 3, r.w - 8, r.h * 0.48, radius);
      ctx.fillStyle = hi;
      ctx.fill();
      ctx.restore();
      const rim = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
      rim.addColorStop(0, 'rgba(251, 240, 210, 0.66)');
      rim.addColorStop(0.5, 'rgba(230, 197, 126, 0.38)');
      rim.addColorStop(1, 'rgba(161, 120, 52, 0.42)');
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = rim;
      roundRect(ctx, r.x + 0.6, r.y + 0.6, r.w - 1.2, r.h - 1.2, radius);
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(251, 240, 210, 0.07)';
      roundRect(ctx, r.x + 3.6, r.y + 3.6, r.w - 7.2, r.h - 7.2, Math.max(0, radius - 3.6));
      ctx.stroke();
    } else {
      const view = this.spring(`${id}:view`);
      this.chip(ctx, r, radius, view.value < 0.995 ? 'rgba(56, 38, 22, 0.82)' : 'rgba(22, 14, 42, 0.78)', 'rgba(230, 197, 126, 0.38)');
    }

    if (o.glow) {
      const pulse = 0.55 + 0.45 * Math.abs(Math.sin(this.time * 4.2));
      roundRect(ctx, r.x - 5, r.y - 5, r.w + 10, r.h + 10, radius + 4);
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = `rgba(243, 213, 142, ${0.55 * pulse})`;
      ctx.stroke();
    }

    const color = o.style === 'primary' ? LUXE.plumInk : o.style === 'ghost' ? C.text : C.gold1;
    const size = o.size ?? 26;
    ctx.save();
    ctx.font = `800 ${size}px ${FONT}`;
    const textW = o.label ? ctx.measureText(o.label).width : 0;
    ctx.restore();
    const tailSize = Math.max(10, Math.round(size * 0.74));
    const tailW = o.tail ? this.measure(ctx, o.tail, tailSize, 700) : 0;
    const tailGap = o.tail ? Math.max(6, Math.round(size * 0.2)) : 0;
    const iconSize = Math.min(r.h * 0.5, size * 0.9);
    const iconGap = o.label && o.icon ? 12 : 0;
    const contentW = (o.icon ? iconSize : 0) + (o.icon && o.label ? iconGap : 0) + textW + tailGap + tailW;
    let tx = cx - contentW / 2;
    if (o.icon) {
      const ix = tx + iconSize / 2;
      ctx.save();
      ctx.fillStyle = o.style === 'primary' ? LUXE.plumInk : C.gold1;
      o.icon(ctx, ix, cy - (o.sub ? 6 : 0), iconSize / 2);
      ctx.restore();
      tx += iconSize + iconGap;
    }
    if (o.label) {
      this.label(
        ctx,
        o.label,
        o.spacing ? tx : tx,
        cy - (o.sub ? 6 : 0) + 1,
        size,
        800,
        color,
        'left',
        1,
        o.style === 'primary' ? 'rgba(255, 248, 224, 0.32)' : undefined,
      );
    }
    if (o.tail) {
      this.label(ctx, o.tail, tx + textW + tailGap, cy - (o.sub ? 6 : 0) + 1, tailSize, 700, color, 'left', 0.74);
    }
    if (o.sub) {
      this.label(ctx, o.sub, cx, cy + size * 0.72, 15, 700, 'rgba(251, 246, 236, 0.62)', 'center');
    }
    ctx.restore();
  }

  private circleButton(
    ctx: CanvasRenderingContext2D,
    id: string,
    cx: number,
    cy: number,
    r: number,
    icon: (ctx: CanvasRenderingContext2D, x: number, y: number, r: number) => void,
    opts: { badge?: string; glow?: boolean; dim?: boolean; ring?: string } = {},
  ): void {
    this.hits.push({ id, kind: 'circle', x: cx, y: cy, w: 0, h: 0, r: r + 8 });
    const sp = this.spring(id);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(sp.value, sp.value);
    ctx.globalAlpha *= opts.dim ? 0.42 : 1;
    // skirt + soft shadow
    ctx.save();
    ctx.shadowColor = 'rgba(2, 1, 8, 0.55)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle = '#0D0820';
    ctx.beginPath();
    ctx.arc(0, 2.5, r, 0, TAU);
    ctx.fill();
    ctx.restore();
    // velvet plum-glass body
    const g = ctx.createLinearGradient(0, -r, 0, r);
    g.addColorStop(0, '#3E2A72');
    g.addColorStop(0.45, '#241648');
    g.addColorStop(1, '#120B28');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
    // top specular
    const gl = ctx.createLinearGradient(0, -r, 0, 0);
    gl.addColorStop(0, 'rgba(251, 240, 210, 0.20)');
    gl.addColorStop(1, 'rgba(251, 240, 210, 0)');
    ctx.fillStyle = gl;
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.42, r * 0.66, r * 0.4, 0, 0, TAU);
    ctx.fill();
    // hairline champagne-gold ring + inner hairline
    const ring = ctx.createLinearGradient(0, -r, 0, r);
    ring.addColorStop(0, 'rgba(251, 240, 210, 0.82)');
    ring.addColorStop(0.5, 'rgba(230, 197, 126, 0.48)');
    ring.addColorStop(1, 'rgba(161, 120, 52, 0.52)');
    ctx.lineWidth = Math.max(1.3, r * 0.07);
    ctx.strokeStyle = opts.ring ?? ring;
    ctx.beginPath();
    ctx.arc(0, 0, r - 0.7, 0, TAU);
    ctx.stroke();
    ctx.lineWidth = 0.9;
    ctx.strokeStyle = 'rgba(251, 240, 210, 0.09)';
    ctx.beginPath();
    ctx.arc(0, 0, r - 3.4, 0, TAU);
    ctx.stroke();
    icon(ctx, 0, 0, r * 0.62);
    if (opts.glow) {
      const pulse = 0.5 + 0.5 * Math.abs(Math.sin(this.time * 5));
      ctx.save();
      ctx.shadowColor = 'rgba(243, 213, 142, 0.9)';
      ctx.shadowBlur = 10;
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = `rgba(251, 240, 210, ${0.4 + 0.5 * pulse})`;
      ctx.beginPath();
      ctx.arc(0, 0, r + 6, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
    if (opts.badge !== undefined) {
      const bx = r * 0.74;
      const by = r * 0.74;
      ctx.save();
      ctx.shadowColor = 'rgba(2, 1, 8, 0.55)';
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 2;
      roundRect(ctx, bx - 16, by - 12, 32, 24, 12);
      const bg = ctx.createLinearGradient(0, by - 12, 0, by + 12);
      bg.addColorStop(0, '#FBF0D2');
      bg.addColorStop(0.55, '#E6C57E');
      bg.addColorStop(1, '#C49B55');
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.restore();
      roundRect(ctx, bx - 16, by - 12, 32, 24, 12);
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(31, 17, 51, 0.45)';
      ctx.stroke();
      this.label(ctx, opts.badge, bx, by + 0.5, 15, 900, LUXE.plumInk, 'center');
    }
    ctx.restore();
  }

  /* ------------------------------------------------------------------- hud */

  private drawHud(ctx: CanvasRenderingContext2D, s: UiState, dt: number): void {
    const top = this.safeTop;
    const H = HUD_H + top;
    const row1 = top + 36;
    const row2 = top + 92;

    // ---- the top rail: a deep obsidian-velvet band with a champagne hairline
    ctx.save();
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(16, 10, 34, 0.99)');
    g.addColorStop(0.62, 'rgba(11, 7, 26, 0.985)');
    g.addColorStop(1, 'rgba(8, 4, 18, 0.97)');
    ctx.fillStyle = g;
    roundRect(ctx, -2, -36, 724, H + 26, 26);
    ctx.fill();
    const sheen = ctx.createLinearGradient(0, 0, 0, top + 44);
    sheen.addColorStop(0, 'rgba(251, 240, 210, 0.075)');
    sheen.addColorStop(1, 'rgba(251, 240, 210, 0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, 720, top + 44);
    const rail = ctx.createLinearGradient(0, 0, 720, 0);
    rail.addColorStop(0, 'rgba(196, 155, 85, 0.30)');
    rail.addColorStop(0.5, 'rgba(243, 213, 142, 0.62)');
    rail.addColorStop(1, 'rgba(196, 155, 85, 0.30)');
    ctx.strokeStyle = rail;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, H - 10);
    ctx.lineTo(720, H - 10);
    ctx.stroke();
    ctx.fillStyle = 'rgba(230, 197, 126, 0.14)';
    ctx.fillRect(0, H - 6, 720, 1);
    const sh = ctx.createLinearGradient(0, H - 10, 0, H + 18);
    sh.addColorStop(0, 'rgba(4, 2, 12, 0.42)');
    sh.addColorStop(1, 'rgba(4, 2, 12, 0)');
    ctx.fillStyle = sh;
    ctx.fillRect(0, H - 10, 720, 28);
    ctx.restore();

    // ---- row 1: stage · name · coins · stars · tension · sound · pause
    const pill: Rect = { x: 14, y: row1 - 22, w: 86, h: 44 };
    this.chip(ctx, pill, 15);
    const wn = this.measure(ctx, String(s.level), 29, 900);
    const wm = this.measure(ctx, `/${s.totalStages}`, 14, 700);
    const tx = pill.x + (pill.w - (wn + 3 + wm)) / 2;
    this.goldLabel(ctx, String(s.level), tx, row1 + 1, 29, 900, 'left');
    this.label(ctx, `/${s.totalStages}`, tx + wn + 3, row1 + 6, 14, 700, C.muted, 'left');
    this.label(ctx, this.fit(ctx, s.stageName, 130, 21, 700), 110, row1, 21, 700, C.text);

    // coin chip — widens with the number so 5-6 digit balances (24,160 · 99,999)
    // never ellipsize to "24,…"; very long balances step the type down a size or two.
    const COIN_X = 250;
    const COIN_TEXT_MAX = 62; // world units: 5-6 digits fit at full 19px; the chip can grow to 108
    let coinSize = 19;
    let coinTxt = this.num(s.coins);
    let coinTxtW = this.measure(ctx, coinTxt, coinSize, 800);
    while (coinTxtW > COIN_TEXT_MAX && coinSize > 13) {
      coinSize -= 1;
      coinTxtW = this.measure(ctx, coinTxt, coinSize, 800);
    }
    if (coinTxtW > COIN_TEXT_MAX) {
      // 10-digit fortunes: compact ("1.2B") instead of an ellipsis
      const v = Math.floor(s.coins);
      coinTxt = v >= 1e9 ? `${(v / 1e9).toFixed(1)}B` : `${(v / 1e6).toFixed(1)}M`;
      coinSize = 19;
      coinTxtW = this.measure(ctx, coinTxt, coinSize, 800);
    }
    const coinW = Math.max(88, Math.min(108, Math.ceil(34 + coinTxtW + 14)));
    const coin: Rect = { x: COIN_X, y: row1 - 19, w: coinW, h: 38 };
    this.chip(ctx, coin, 19, 'rgba(46, 32, 18, 0.72)', 'rgba(230, 197, 126, 0.46)');
    this.iconCoin(ctx, coin.x + 20, row1, 10.5);
    this.goldLabel(ctx, coinTxt, coin.x + 34, row1 + 1, coinSize, 800, 'left');

    // star chip — follows the coin chip so the wider coin never collides
    const star: Rect = { x: coin.x + coin.w + 6, y: row1 - 19, w: 74, h: 38 };
    this.chip(ctx, star, 19, 'rgba(22, 14, 42, 0.78)', 'rgba(230, 197, 126, 0.32)');
    this.iconStar(ctx, star.x + 19, row1, 10.5);
    this.goldLabel(ctx, this.fit(ctx, this.num(s.totalStars), 36, 19, 800), star.x + 33, row1 + 1, 19, 800, 'left');

    // tension badge: the visible difficulty dial (forced-row timer)
    const badge: Rect = { x: star.x + star.w + 6, y: row1 - 19, w: 138, h: 38 };
    if (s.dropEvery <= 0) {
      this.chip(ctx, badge, 19, 'rgba(22, 14, 42, 0.78)', 'rgba(230, 197, 126, 0.36)');
      const txt = t(s.lang, 'safe');
      const tw = this.measure(ctx, txt, 19, 800);
      const startX = badge.x + (badge.w - (tw + 16)) / 2;
      ctx.save();
      ctx.fillStyle = C.gold1;
      ctx.shadowColor = 'rgba(243, 213, 142, 0.8)';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(startX + 5, row1, 5, 0, TAU);
      ctx.fill();
      ctx.restore();
      this.label(ctx, txt, startX + 16, row1 + 1, 19, 800, C.text);
    } else {
      const left = Math.max(0, s.shotsUntilRow);
      const warn = left <= 2;
      const mid = !warn && left <= Math.max(3, Math.ceil(s.dropEvery * 0.4));
      const tone = warn ? '255, 123, 142' : mid ? '232, 180, 106' : '230, 197, 126';
      const blink = warn ? 0.5 + 0.5 * Math.abs(Math.sin(this.time * 7)) : 0.5;
      const fill = warn ? `rgba(${tone}, ${0.16 + 0.1 * blink})` : `rgba(${tone}, 0.10)`;
      this.chip(ctx, badge, 19, fill, `rgba(${tone}, ${warn ? 0.62 : 0.42})`);
      const pulse = warn ? 0.65 + 0.35 * Math.abs(Math.sin(this.time * 9)) : 1;
      const col = warn ? LUXE.roseSoft : mid ? LUXE.goldLight : C.gold1;
      if (left <= 0) {
        this.label(ctx, t(s.lang, 'dropNow'), badge.x + badge.w / 2, row1 + 1, 20, 900, col, 'center', pulse);
      } else {
        this.iconDrop(ctx, badge.x + 21, row1, 10.5, col);
        this.label(ctx, t(s.lang, 'dropLabel'), badge.x + 36, row1 + 1, 16, 800, col);
        this.label(ctx, String(left), badge.x + badge.w - 16, row1 + 1, 24, 900, col, 'right', pulse);
      }
    }

    // sound + pause circular buttons (row 1, right end)
    this.circleButton(ctx, 'sound', 610, row1, 21, (c, x, y, r) => this.iconSound(c, x, y, r, s.sfx), {
      ring: s.sfx ? undefined : 'rgba(251, 246, 236, 0.28)',
    });
    this.circleButton(ctx, 'pause', 670, row1, 21, (c, x, y, r) => this.iconPause(c, x, y, r, C.gold1));

    // ---- row 2: mission · track · star-par chip · score
    const m = s.mission;
    if (m) {
      this.iconMission(ctx, m.kind, 30, row2, 13, m.done ? C.gold1 : C.gold2);
      const countText = `${this.num(Math.min(m.have, m.goal))} / ${this.num(m.goal)}`;
      const cw = this.measure(ctx, countText, 21, 800);
      const lab = this.fit(ctx, m.label, Math.max(60, 240 - cw - 10), 21, 700);
      const lw = this.measure(ctx, lab, 21, 700);
      this.label(ctx, lab, 50, row2, 21, 700, C.text);
      this.goldLabel(ctx, countText, 50 + lw + 10, row2 + 1, 21, 800, 'left');

      const tr: Rect = { x: 298, y: row2 - 8, w: 156, h: 16 };
      this.chip(ctx, tr, 8, 'rgba(10, 6, 24, 0.62)', 'rgba(230, 197, 126, 0.30)');
      const ratio = Math.max(0, Math.min(1, this.ratioSmooth));
      if (ratio > 0.005) {
        ctx.save();
        roundRect(ctx, tr.x + 2, tr.y + 2, tr.w - 4, tr.h - 4, 6);
        ctx.clip();
        const fg = ctx.createLinearGradient(tr.x, 0, tr.x + tr.w, 0);
        fg.addColorStop(0, '#C49B55');
        fg.addColorStop(0.55, '#F3D58E');
        fg.addColorStop(1, '#FBF0D2');
        ctx.fillStyle = fg;
        roundRect(ctx, tr.x + 2, tr.y + 2, Math.max(10, (tr.w - 4) * ratio), tr.h - 4, 6);
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 253, 244, 0.45)';
        roundRect(ctx, tr.x + 4, tr.y + 3.5, Math.max(6, (tr.w - 4) * ratio - 4), 3, 1.5);
        ctx.fill();
        ctx.restore();
      }
    }

    // "remaining shots for ★★★" chip
    const parLeft = Math.max(0, s.parLeft);
    const parOn = parLeft > 0;
    const par: Rect = { x: 462, y: row2 - 17, w: 118, h: 34 };
    this.chip(
      ctx,
      par,
      17,
      parOn ? 'rgba(46, 32, 18, 0.72)' : 'rgba(22, 14, 42, 0.62)',
      parOn ? 'rgba(230, 197, 126, 0.46)' : 'rgba(251, 246, 236, 0.12)',
    );
    this.iconStar(ctx, par.x + 18, row2, 9.5, parOn ? '#F3D58E' : 'rgba(251, 246, 236, 0.24)');
    this.label(ctx, t(s.lang, 'parTriple'), par.x + 30, row2 + 1, 14, 800, parOn ? 'rgba(243, 213, 142, 0.92)' : 'rgba(251, 246, 236, 0.36)');
    this.goldLabel(ctx, String(parLeft), par.x + par.w - 13, row2 + 1, 21, 900, 'right', parOn ? 1 : 0.4);

    // score
    this.goldLabel(ctx, this.num(s.score), 704, row2 + 1, 27, 900, 'right');

    void dt;
  }

  /* --------------------------------------------------------- field buttons */

  private drawFieldButtons(ctx: CanvasRenderingContext2D, s: UiState, worldH: number): void {
    this.drawTool(ctx, 'bomb', 48, worldH - 232, 34, s.bomb, s.canBomb && s.bomb > 0, s.charged === 'bomb');
    this.drawTool(ctx, 'rainbow', 48, worldH - 148, 34, s.rainbow, s.canRainbow && s.rainbow > 0, s.charged === 'rainbow');

    // swap button + the next-bubble tap zone beside the launcher
    const sx = 596 - 78;
    const sy = worldH - 96;
    this.hits.push({ id: 'swap', kind: 'circle', x: 596, y: sy, w: 0, h: 0, r: 52 });
    this.hits.push({ id: 'swap', kind: 'circle', x: sx, y: sy, w: 0, h: 0, r: 46 });
    ctx.save();
    const sp = this.spring('swap');
    ctx.translate(sx, sy);
    ctx.scale(sp.value, sp.value);
    // skirt + soft shadow
    ctx.save();
    ctx.shadowColor = 'rgba(2, 1, 8, 0.55)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle = '#0D0820';
    ctx.beginPath();
    ctx.arc(0, 2.5, 32, 0, TAU);
    ctx.fill();
    ctx.restore();
    // velvet plum-glass disc
    const g = ctx.createLinearGradient(0, -32, 0, 32);
    g.addColorStop(0, '#3E2A72');
    g.addColorStop(0.45, '#241648');
    g.addColorStop(1, '#120B28');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 32, 0, TAU);
    ctx.fill();
    const gl = ctx.createLinearGradient(0, -32, 0, 0);
    gl.addColorStop(0, 'rgba(251, 240, 210, 0.20)');
    gl.addColorStop(1, 'rgba(251, 240, 210, 0)');
    ctx.fillStyle = gl;
    ctx.beginPath();
    ctx.ellipse(0, -13.5, 21, 13, 0, 0, TAU);
    ctx.fill();
    // hairline champagne-gold ring + inner hairline
    const ring = ctx.createLinearGradient(0, -32, 0, 32);
    ring.addColorStop(0, 'rgba(251, 240, 210, 0.8)');
    ring.addColorStop(0.5, 'rgba(230, 197, 126, 0.5)');
    ring.addColorStop(1, 'rgba(161, 120, 52, 0.55)');
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = ring;
    ctx.beginPath();
    ctx.arc(0, 0, 31.2, 0, TAU);
    ctx.stroke();
    ctx.lineWidth = 0.9;
    ctx.strokeStyle = 'rgba(251, 240, 210, 0.10)';
    ctx.beginPath();
    ctx.arc(0, 0, 28, 0, TAU);
    ctx.stroke();
    this.iconSwap(ctx, 0, 0, 25, '#F3D58E');
    if (this.swapPulseT < 0.45) {
      const k = 1 - this.swapPulseT / 0.45;
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = `rgba(251, 240, 210, ${0.8 * k})`;
      ctx.beginPath();
      ctx.arc(0, 0, 32 + (1 - k) * 22, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawTool(
    ctx: CanvasRenderingContext2D,
    id: 'bomb' | 'rainbow',
    cx: number,
    cy: number,
    r: number,
    count: number,
    usable: boolean,
    loaded: boolean,
  ): void {
    this.hits.push({ id, kind: 'circle', x: cx, y: cy, w: 0, h: 0, r: r + 6 });
    const sp = this.spring(id);
    const dim = count <= 0 || !usable;
    const breathe = usable && !loaded ? 1 + 0.02 * Math.sin(this.time * 3.4) : 1;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(sp.value * breathe, sp.value * breathe);
    ctx.globalAlpha *= dim ? 0.45 : 1;

    // skirt + soft shadow
    ctx.save();
    ctx.shadowColor = 'rgba(2, 1, 8, 0.55)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 7;
    ctx.fillStyle = '#0D0820';
    ctx.beginPath();
    ctx.arc(0, 3.5, r, 0, TAU);
    ctx.fill();
    ctx.restore();

    // velvet plum-glass body
    const g = ctx.createLinearGradient(0, -r, 0, r);
    g.addColorStop(0, '#3E2A72');
    g.addColorStop(0.45, '#241648');
    g.addColorStop(1, '#120B28');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
    const gl = ctx.createLinearGradient(0, -r, 0, 0);
    gl.addColorStop(0, 'rgba(251, 240, 210, 0.22)');
    gl.addColorStop(1, 'rgba(251, 240, 210, 0)');
    ctx.fillStyle = gl;
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.42, r * 0.64, r * 0.38, 0, 0, TAU);
    ctx.fill();

    // the clean classic special orb (no characters inside the bubble buttons)
    if (id === 'bomb') {
      drawBombOrb(ctx, 0, r * 0.18, r * 0.6, this.time, 1);
    } else {
      drawRainbowOrb(ctx, 0, 0, r * 0.66, this.time, 1);
    }

    // hairline champagne-gold double ring
    const ring = ctx.createLinearGradient(0, -r, 0, r);
    ring.addColorStop(0, loaded ? 'rgba(251, 240, 210, 0.95)' : 'rgba(251, 240, 210, 0.78)');
    ring.addColorStop(0.5, 'rgba(230, 197, 126, 0.5)');
    ring.addColorStop(1, 'rgba(161, 120, 52, 0.55)');
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = ring;
    ctx.beginPath();
    ctx.arc(0, 0, r - 1, 0, TAU);
    ctx.stroke();
    ctx.lineWidth = 0.9;
    ctx.strokeStyle = 'rgba(251, 240, 210, 0.12)';
    ctx.beginPath();
    ctx.arc(0, 0, r - 4.5, 0, TAU);
    ctx.stroke();

    // count badge: a small brushed-gold pin
    const bx = r * 0.72;
    const by = r * 0.72;
    ctx.save();
    ctx.shadowColor = 'rgba(2, 1, 8, 0.55)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 2;
    roundRect(ctx, bx - 16, by - 12, 32, 24, 12);
    if (count > 0) {
      const bg = ctx.createLinearGradient(0, by - 12, 0, by + 12);
      bg.addColorStop(0, '#FBF0D2');
      bg.addColorStop(0.55, '#E6C57E');
      bg.addColorStop(1, '#C49B55');
      ctx.fillStyle = bg;
    } else {
      ctx.fillStyle = '#3A2E5E';
    }
    ctx.fill();
    ctx.restore();
    roundRect(ctx, bx - 16, by - 12, 32, 24, 12);
    ctx.lineWidth = 1;
    ctx.strokeStyle = count > 0 ? 'rgba(31, 17, 51, 0.45)' : 'rgba(251, 246, 236, 0.16)';
    ctx.stroke();
    this.label(ctx, String(count), bx, by + 0.5, 15, 900, count > 0 ? LUXE.plumInk : 'rgba(251, 246, 236, 0.65)', 'center');

    if (usable && count > 0) {
      const pulse = loaded ? 0.5 + 0.5 * Math.abs(Math.sin(this.time * 5)) : 0.55 + 0.35 * Math.abs(Math.sin(this.time * 4));
      ctx.save();
      ctx.shadowColor = 'rgba(243, 213, 142, 0.9)';
      ctx.shadowBlur = 10;
      ctx.lineWidth = loaded ? 2.8 : 1.8;
      ctx.strokeStyle = `rgba(251, 240, 210, ${loaded ? 0.4 + 0.5 * pulse : 0.22 * pulse})`;
      ctx.beginPath();
      ctx.arc(0, 0, r + 6, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  /* ---------------------------------------------------------------- banner */

  private drawBeatBanner(ctx: CanvasRenderingContext2D, s: UiState, worldH: number): void {
    const b = s.banner;
    if (!b) return;
    const w = 540;
    const h = 118;
    const x = (720 - w) / 2;
    const y = worldH * 0.27 - h / 2;
    const k = easeOutBack(clamp01(this.enterT / 0.4));
    ctx.save();
    ctx.globalAlpha = clamp01(this.enterT / 0.16);
    ctx.translate(360, y + h / 2);
    ctx.scale(0.72 + 0.28 * k, 0.72 + 0.28 * k);
    ctx.translate(-360, -(y + h / 2));
    ctx.save();
    ctx.shadowColor = 'rgba(2, 1, 8, 0.62)';
    ctx.shadowBlur = 30;
    ctx.shadowOffsetY = 14;
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, 'rgba(40, 26, 76, 0.96)');
    g.addColorStop(1, 'rgba(14, 9, 30, 0.97)');
    roundRect(ctx, x, y, w, h, 28);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.restore();
    roundRect(ctx, x + 0.7, y + 0.7, w - 1.4, h - 1.4, 27.5);
    ctx.lineWidth = 1.5;
    const rim = ctx.createLinearGradient(0, y, 0, y + h);
    rim.addColorStop(0, 'rgba(251, 240, 210, 0.85)');
    rim.addColorStop(0.5, 'rgba(230, 197, 126, 0.42)');
    rim.addColorStop(1, 'rgba(196, 155, 85, 0.42)');
    ctx.strokeStyle = rim;
    ctx.stroke();
    roundRect(ctx, x + 5, y + 5, w - 10, h - 10, 23);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(251, 240, 210, 0.08)';
    ctx.stroke();
    const tk = easeOutCubic(clamp01((this.enterT - 0.06) / 0.3));
    this.label(ctx, b.title, 360, y + 42 - (1 - tk) * 12, 34, 800, C.gold1, 'center', tk, 'rgba(20, 10, 4, 0.6)');
    const bk = easeOutCubic(clamp01((this.enterT - 0.16) / 0.3));
    this.label(ctx, b.body, 360, y + 84 - (1 - bk) * 10, 24, 700, C.text, 'center', bk);
    ctx.restore();
  }

  private drawToast(ctx: CanvasRenderingContext2D, s: UiState, worldH: number, yOverride?: number): void {
    const toast = s.toast;
    if (!toast) return;
    if (toast.text !== this.toastKey) {
      this.toastKey = toast.text;
      this.toastT = 0;
    }
    this.toastT += 0.016;
    const inK = easeOutBack(clamp01(this.toastT / 0.28));
    const outK = clamp01(toast.left / 0.25);
    const y = yOverride ?? worldH - 310;
    const w = Math.min(640, Math.max(240, this.measure(ctx, toast.text, 21, 700) + 64));
    ctx.save();
    ctx.globalAlpha = clamp01(this.toastT / 0.12) * outK;
    ctx.translate(360, y + (1 - inK) * 18);
    ctx.save();
    ctx.shadowColor = 'rgba(2, 1, 8, 0.55)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 6;
    roundRect(ctx, -w / 2, -24, w, 48, 24);
    ctx.fillStyle = 'rgba(16, 10, 34, 0.9)';
    ctx.fill();
    ctx.restore();
    roundRect(ctx, -w / 2, -24, w, 48, 24);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = 'rgba(230, 197, 126, 0.42)';
    ctx.stroke();
    this.label(ctx, toast.text, 0, 1, 21, 700, C.text, 'center');
    ctx.restore();
  }

  /* ------------------------------------------------------------------ menu */

  private drawMenu(ctx: CanvasRenderingContext2D, s: UiState, H: number): void {
    // 0.5-second title screen: the title, ONE aim-&-pop scene with the real gameplay
    // launch dock, ONE champagne-gold CTA, a slim sub row (처음부터 · 도감 · 상점) and
    // the HTML promo pills at the foot. Everything else (how-to, 20-stage road, stats,
    // character album, coin shop) lives inside the "도감 · 상점" sheet.
    const sc = ctx.createLinearGradient(0, 0, 0, H);
    sc.addColorStop(0, 'rgba(8, 4, 20, 0.34)');
    sc.addColorStop(0.42, 'rgba(8, 4, 20, 0.06)');
    sc.addColorStop(1, 'rgba(6, 3, 16, 0.46)');
    ctx.fillStyle = sc;
    ctx.fillRect(0, 0, 720, H);
    const top = this.safeTop;
    const halo = ctx.createRadialGradient(360, top + 250, 12, 360, top + 250, 380);
    halo.addColorStop(0, 'rgba(243, 213, 142, 0.15)');
    halo.addColorStop(0.5, 'rgba(120, 78, 180, 0.09)');
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, top, 720, 660);

    const enter = (i: number, back = false) => {
      const k = clamp01((this.enterT - 0.03 - i * 0.05) / 0.36);
      return {
        a: clamp01(k * 1.7),
        dy: (1 - easeOutCubic(k)) * 22,
        sc: back ? 0.9 + 0.1 * easeOutBack(k) : 1,
      };
    };

    // ---- top bar: language selector (left) · crisp sound button (right)
    {
      const e = enter(0);
      const barTop = top + 30;
      ctx.save();
      ctx.globalAlpha *= e.a;
      ctx.translate(0, e.dy);
      // language pill: current code + chevron
      const langLabel = s.lang === 'ko' ? 'KO' : 'EN';
      const lw = this.measure(ctx, langLabel, 23, 800) + 2 * langLabel.length;
      const pill: Rect = { x: 36, y: barTop, w: 24 + lw + 10 + 17 + 20, h: 59 };
      this.hits.push({ id: 'lang', kind: 'rect', x: pill.x - 6, y: pill.y - 10, w: pill.w + 12, h: pill.h + 20, r: 0 });
      const ls = this.spring('lang');
      const pcx = pill.x + pill.w / 2;
      const pcy = pill.y + pill.h / 2;
      ctx.save();
      ctx.translate(pcx, pcy);
      ctx.scale(ls.value, ls.value);
      ctx.translate(-pcx, -pcy);
      this.chip(ctx, pill, 29.5, 'rgba(18, 11, 46, 0.62)', 'rgba(243, 213, 142, 0.45)');
      this.label(ctx, langLabel, pill.x + 24, pcy + 1, 23, 800, C.text);
      this.iconChevron(ctx, pill.x + pill.w - 22, pcy + 1, 8, C.gold1);
      ctx.restore();

      // crisp sound icon button (no long text pill)
      const bcx = 720 - 36 - 37;
      const bcy = barTop + 37;
      this.hits.push({ id: 'sound', kind: 'circle', x: bcx, y: bcy, w: 0, h: 0, r: 48 });
      const ss = this.spring('sound');
      ctx.save();
      ctx.translate(bcx, bcy);
      ctx.scale(ss.value, ss.value);
      ctx.beginPath();
      ctx.arc(0, 0, 37, 0, TAU);
      ctx.fillStyle = 'rgba(18, 11, 46, 0.62)';
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = s.sfx ? 'rgba(243, 213, 142, 0.5)' : 'rgba(243, 213, 142, 0.26)';
      ctx.stroke();
      this.iconSound(ctx, 0, 0, 18, s.sfx);
      ctx.restore();
      ctx.restore();
    }

    // ---- title block
    const titleTop = top + 155;
    const hasSub = s.lang === 'ko';
    const eyebrowH = 23;
    const gap1 = 18;
    const logoH = 102;
    const gap2 = 17;
    const subH = 20;
    const gap3 = 26;
    const promiseH = 42;
    const titleH = eyebrowH + gap1 + logoH + gap2 + (hasSub ? subH + gap3 : 0) + promiseH;
    {
      const e = enter(1, true);
      ctx.save();
      ctx.globalAlpha *= e.a;
      ctx.translate(0, e.dy);
      let ty = titleTop;
      this.gradientSpaced(ctx, 'KOMI & MOMO', 360, ty + eyebrowH / 2, 23, 800, 8.2, ['#FFF3DA', '#F6CFD4', '#E9C9F2']);
      ty += eyebrowH + gap1;
      {
        const logo = t(s.lang, 'title').toUpperCase();
        let logoSize = 96;
        while (this.measure(ctx, logo, logoSize, 900) > 640 && logoSize > 40) logoSize -= 2;
        ctx.save();
        ctx.translate(360, ty + logoH / 2);
        ctx.scale(e.sc, e.sc);
        ctx.translate(-360, -(ty + logoH / 2));
        ctx.save();
        ctx.font = `900 ${logoSize}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = 'rgba(20, 10, 60, 0.7)';
        ctx.shadowBlur = 24;
        ctx.shadowOffsetY = 6;
        const lg = ctx.createLinearGradient(0, ty + logoH / 2 - logoSize * 0.5, 0, ty + logoH / 2 + logoSize * 0.5);
        lg.addColorStop(0, '#FFF9E0');
        lg.addColorStop(0.38, '#F7DD9E');
        lg.addColorStop(0.68, '#DEB76A');
        lg.addColorStop(1, '#B58A45');
        ctx.fillStyle = lg;
        ctx.fillText(logo, 360, ty + logoH / 2 + 2);
        ctx.restore();
        ctx.restore();
      }
      ty += logoH + gap2;
      if (hasSub) {
        this.spaced(ctx, 'BUBBLE SHOOTER', 360, ty + subH / 2, 20, 700, '#C6B4EA', 7.2);
        ty += subH + gap3;
      }
      // one-line action promise
      this.label(ctx, t(s.lang, 'promise'), 360, ty + promiseH / 2, 32, 700, LUXE.sheen, 'center', 1, 'rgba(6, 3, 22, 0.55)');
      ctx.restore();
    }

    // ---- layout anchors (bottom-up): promo band · sub row · CTA · cue scene
    const PROMO_BAND_CSS = 56;
    const aboutH = Math.max(24, Math.ceil(PROMO_BAND_CSS / this.cssScale));
    const footerCenterY = H - 16 - aboutH / 2;
    const footerTop = footerCenterY - aboutH / 2;
    const hasCont = s.canContinue;
    const subRowH = 66;
    const subBottom = footerTop - 22;
    const subTop = subBottom - subRowH;
    const ctaH = 111;
    const ctaTop = subTop - 24 - ctaH;
    const cueTop = titleTop + titleH;
    const cueBottom = ctaTop - 26;
    const cueH = Math.max(120, cueBottom - cueTop);
    const SCENE_TOP = 480;
    const SCENE_BOTTOM = 120;
    const SCENE_H = SCENE_TOP + SCENE_BOTTOM;
    const sceneScale = Math.min(1, cueH / SCENE_H);
    const pivotX = 360;
    const pivotY = cueTop + (cueH - SCENE_H * sceneScale) / 2 + SCENE_TOP * sceneScale;

    // ---- the aim & pop scene: ceiling trio + real launch-dock cannon + aim dots + "3개 팡!"
    {
      const e = enter(2);
      ctx.save();
      ctx.globalAlpha *= e.a;
      ctx.translate(0, e.dy);
      this.drawMenuScene(ctx, pivotX, pivotY, sceneScale, s);
      ctx.restore();
    }

    // ---- CTA: ONE prominent champagne-gold button
    {
      const e = enter(3, true);
      ctx.save();
      ctx.globalAlpha *= e.a;
      ctx.translate(0, e.dy);
      ctx.translate(360, ctaTop + ctaH / 2);
      ctx.scale(e.sc, e.sc);
      ctx.translate(-360, -(ctaTop + ctaH / 2));
      const r: Rect = { x: 37, y: ctaTop, w: 646, h: ctaH };
      this.button(ctx, hasCont ? 'continue' : 'play', r, {
        style: 'primary',
        label: hasCont ? t(s.lang, 'continueGo') : t(s.lang, 'play'),
        tail: hasCont ? continueTail(s.lang, s.continueStage) : undefined,
        size: 37,
        radius: ctaH / 2,
        icon: (c, x, y, rr) => tri(c, x + 2, y, rr * 1.05, Math.PI / 2),
      });
      ctx.restore();
    }

    // ---- sub row: "처음부터" text link (progress only) + "도감 · 상점 ⌄" pill
    {
      const e = enter(4);
      const pillLabel = t(s.lang, 'albumShop');
      const pillTextW = this.measure(ctx, pillLabel, 24, 700);
      const pillW = 28 + 26 + 12 + pillTextW + 10 + 16 + 24;
      const linkLabel = t(s.lang, 'freshStart');
      const linkW = hasCont ? this.measure(ctx, linkLabel, 25, 600) : 0;
      const gap = 30;
      const total = (hasCont ? linkW + gap : 0) + pillW;
      let lx = 360 - total / 2;
      const cy = subTop + subRowH / 2;
      ctx.save();
      ctx.globalAlpha *= e.a;
      ctx.translate(0, e.dy);
      if (hasCont) {
        this.hits.push({ id: 'freshStart', kind: 'rect', x: lx - 14, y: cy - 33, w: linkW + 28, h: 66, r: 0 });
        const sp = this.spring('freshStart');
        ctx.save();
        ctx.translate(lx + linkW / 2, cy);
        ctx.scale(sp.value, sp.value);
        ctx.translate(-(lx + linkW / 2), -cy);
        this.label(ctx, linkLabel, lx, cy + 1, 25, 600, '#D5C8F0');
        ctx.restore();
        lx += linkW + gap;
      }
      const pr: Rect = { x: lx, y: subTop, w: pillW, h: subRowH };
      this.hits.push({ id: 'albumShop', kind: 'rect', x: pr.x - 4, y: pr.y - 4, w: pr.w + 8, h: pr.h + 8, r: 0 });
      const ps = this.spring('albumShop');
      ctx.save();
      ctx.translate(pr.x + pr.w / 2, cy);
      ctx.scale(ps.value, ps.value);
      ctx.translate(-(pr.x + pr.w / 2), -cy);
      this.chip(ctx, pr, subRowH / 2, 'rgba(20, 12, 52, 0.66)', 'rgba(230, 197, 126, 0.4)');
      this.iconGrid(ctx, pr.x + 28 + 13, cy, 13, C.gold1);
      this.label(ctx, pillLabel, pr.x + 28 + 26 + 12, cy + 1, 24, 700, C.text);
      this.iconChevron(ctx, pr.x + pr.w - 24 - 8, cy + 1, 8, C.gold1);
      ctx.restore();
      ctx.restore();
    }

    // ---- footer: the HTML promo link row (Ajak Studio ↗ · Ajak ↗) floats over this spot
    if (!this.albumOpen) this.promoAnchor = { x: 360, y: footerCenterY };

    // ---- "도감 · 상점" bottom sheet (character album · stats · coin shop)
    if (this.albumOpen) this.drawAlbumSheet(ctx, s, H);
  }

  /** The title screen's aim-&-pop scene, authored around the turret pivot (0, 0). */
  private drawMenuScene(ctx: CanvasRenderingContext2D, cx: number, cy: number, k: number, s: UiState): void {
    const TARGET = { x: -31, y: -329 };
    const BUB = 102;
    // the barrel aims straight at the lower matching mint bubble
    const angle = Math.atan2(TARGET.x, -TARGET.y);
    const CANNON_K = 1.08;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(k, k);

    // warm glow behind the matching trio
    ctx.save();
    const glow = ctx.createRadialGradient(20, -366, 6, 20, -366, 244);
    glow.addColorStop(0, 'rgba(255, 231, 180, 0.42)');
    glow.addColorStop(0.55, 'rgba(243, 213, 142, 0.14)');
    glow.addColorStop(1, 'rgba(243, 213, 142, 0)');
    ctx.translate(20, -366);
    ctx.scale(1, 140 / 244);
    ctx.translate(-20, 366);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(20, -366, 244, 0, TAU);
    ctx.fill();
    ctx.restore();

    // sparkles around the bursting trio
    ctx.save();
    ctx.fillStyle = '#FFEDC4';
    this.sparkle(ctx, -188, -275, 25);
    this.sparkle(ctx, 247, -297, 25);
    ctx.globalAlpha *= 0.9;
    this.sparkle(ctx, 225, -415, 17);
    ctx.restore();

    // faint dotted baseline like the play field floor
    ctx.save();
    ctx.strokeStyle = 'rgba(243, 213, 142, 0.22)';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([2.6, 11]);
    ctx.beginPath();
    ctx.moveTo(-286, -40);
    ctx.lineTo(286, -40);
    ctx.stroke();
    ctx.restore();

    // glowing dotted aim line from the tilted muzzle to the matching trio
    const tipD = (45 + 48) * CANNON_K;
    const targetDist = Math.hypot(TARGET.x, TARGET.y);
    const d0 = tipD + 12;
    const d1 = targetDist - BUB / 2 - 8;
    for (let d = d0; d <= d1; d += 22) {
      const t01 = (d - d0) / Math.max(1, d1 - d0);
      ctx.save();
      ctx.globalAlpha *= 0.95 - 0.45 * t01;
      ctx.shadowColor = 'rgba(255, 214, 130, 0.85)';
      ctx.shadowBlur = 10;
      ctx.fillStyle = '#FFE9B8';
      ctx.beginPath();
      ctx.arc(Math.sin(angle) * d, -Math.cos(angle) * d, 5.6, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    // ceiling cluster: dim neighbours + the 3 glowing matching mint Komi bubbles
    const row1Y = -417;
    this.menuBubble(ctx, 'sky', -192, row1Y, BUB, false);
    this.menuBubble(ctx, 'pink', 129, row1Y, BUB, false);
    this.menuBubble(ctx, 'violet', 236, row1Y, BUB, false);
    this.menuBubble(ctx, 'mint', -85, row1Y, BUB, true);
    this.menuBubble(ctx, 'mint', 22, row1Y, BUB, true);
    this.menuBubble(ctx, 'mint', TARGET.x, TARGET.y, BUB, true);

    // the EXACT gameplay launch dock + tilted barrel (shared src/cannon.ts)
    drawLaunchDock(ctx, { x: 0, y: 0, angle, scale: CANNON_K });
    // loaded mint bubble on the muzzle, lifted by a warm glow
    ctx.save();
    ctx.shadowColor = 'rgba(255, 220, 140, 0.5)';
    ctx.shadowBlur = 26;
    ctx.shadowOffsetY = 6;
    this.bubbleImg(ctx, 'mint', 0, 0, 92, 1);
    ctx.restore();

    // "3개 팡!" gold pill badge
    ctx.save();
    ctx.translate(160, -238);
    ctx.rotate(-0.087);
    const txt = t(s.lang, 'pang');
    const tw = this.measure(ctx, txt, 27, 900);
    const pw = tw + 2 * 22;
    const ph = 55;
    ctx.save();
    ctx.shadowColor = 'rgba(4, 2, 16, 0.55)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 8;
    roundRect(ctx, -pw / 2, -ph / 2, pw, ph, ph / 2);
    const bg = ctx.createLinearGradient(0, -ph / 2, 0, ph / 2);
    bg.addColorStop(0, '#FFF3D2');
    bg.addColorStop(0.5, '#F3D187');
    bg.addColorStop(1, '#D8A952');
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.shadowColor = 'rgba(255, 206, 120, 0.55)';
    ctx.shadowBlur = 16;
    roundRect(ctx, -pw / 2, -ph / 2, pw, ph, ph / 2);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = 'rgba(255, 250, 230, 0.7)';
    ctx.stroke();
    ctx.restore();
    this.label(ctx, txt, 1, 1, 27, 900, '#241505', 'center');
    ctx.restore();

    ctx.restore();
  }

  private menuBubble(ctx: CanvasRenderingContext2D, id: ColorId, x: number, y: number, size: number, lit: boolean): void {
    const r = size / 2;
    ctx.save();
    if (lit) {
      ctx.save();
      ctx.shadowColor = 'rgba(255, 220, 140, 0.7)';
      ctx.shadowBlur = 30;
      ctx.shadowOffsetY = 6;
      this.bubbleImg(ctx, id, x, y, size, 1);
      ctx.restore();
      ctx.beginPath();
      ctx.arc(x, y, r - 1.5, 0, TAU);
      ctx.lineWidth = 2.8;
      ctx.strokeStyle = 'rgba(255, 240, 200, 0.85)';
      ctx.shadowColor = 'rgba(255, 214, 130, 0.6)';
      ctx.shadowBlur = 20;
      ctx.stroke();
    } else {
      ctx.globalAlpha *= 0.48;
      const c = ctx as CanvasRenderingContext2D & { filter?: string };
      if (typeof c.filter === 'string') c.filter = 'saturate(0.68) brightness(0.82)';
      this.bubbleImg(ctx, id, x, y, size, 1);
    }
    ctx.restore();
  }

  /** "도감 · 상점" bottom sheet: stats · 10-slot character album · Bomb/Rainbow shop. */
  private drawAlbumSheet(ctx: CanvasRenderingContext2D, s: UiState, H: number): void {
    const e = easeOutCubic(clamp01(this.sheetT));
    const sheetH = 514;
    const w = 680;
    const x = 20;
    const baseY = H - 16 - sheetH;
    const y = baseY + (1 - e) * 70;
    const padX = 34;

    // The base menu is fully covered: drop its hits so the sheet is the only
    // interactive layer (scrim closes · panel body holds · sheet buttons act).
    this.hits.length = 0;
    ctx.save();
    ctx.fillStyle = `rgba(6, 3, 16, ${0.66 * e})`;
    ctx.fillRect(0, 0, 720, H);
    ctx.restore();
    this.hits.push({ id: 'sheetScrim', kind: 'rect', x: 0, y: 0, w: 720, h: H, r: 0 });

    ctx.save();
    ctx.globalAlpha *= e;
    this.panel(ctx, x, y, w, sheetH);
    this.hits.push({ id: 'sheetBody', kind: 'rect', x, y, w, h: sheetH, r: 0 });

    // grabber
    roundRect(ctx, 360 - 36, y + 13, 72, 6, 3);
    ctx.fillStyle = 'rgba(243, 213, 142, 0.35)';
    ctx.fill();

    // ---- header: title · coin chip · close
    const headY = y + 58;
    this.goldLabel(ctx, t(s.lang, 'albumShop'), x + padX, headY + 1, 34, 800, 'left');
    const ccx = x + w - padX - 26;
    const ccy = headY;
    this.hits.push({ id: 'sheetClose', kind: 'circle', x: ccx, y: ccy, w: 0, h: 0, r: 42 });
    const cs = this.spring('sheetClose');
    ctx.save();
    ctx.translate(ccx, ccy);
    ctx.scale(cs.value, cs.value);
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, TAU);
    ctx.fillStyle = 'rgba(18, 11, 46, 0.72)';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = 'rgba(243, 213, 142, 0.5)';
    ctx.stroke();
    this.iconClose(ctx, 0, 0, 9, C.gold1);
    ctx.restore();

    const coinTxt = this.num(s.coins);
    const coinTxtW = Math.min(150, this.measure(ctx, coinTxt, 26, 800));
    const chipW = 28 + 20 + 14 + coinTxtW + 20;
    const chipR: Rect = { x: ccx - 26 - 16 - chipW, y: headY - 26, w: chipW, h: 52 };
    this.chip(ctx, chipR, 26, 'rgba(46, 32, 18, 0.72)', 'rgba(230, 197, 126, 0.46)');
    this.iconCoin(ctx, chipR.x + 28, headY, 14);
    this.goldLabel(ctx, this.fit(ctx, coinTxt, 150, 26, 800), chipR.x + 48, headY + 1, 26, 800, 'left');

    ctx.fillStyle = 'rgba(230, 197, 126, 0.18)';
    ctx.fillRect(x + padX, y + 98, w - padX * 2, 1.2);

    // ---- character collection: all 10 slots
    this.spaced(ctx, t(s.lang, 'collectionLabel'), 360, y + 126, 16, 800, C.muted, 1.8);
    this.drawMedallions(ctx, y + 182, 59, s);

    // ---- best / stars / stamps
    {
      const sy = y + 232;
      ctx.fillStyle = 'rgba(230, 197, 126, 0.16)';
      for (const px of [270, 450]) {
        ctx.beginPath();
        ctx.ellipse(px, sy + 18, 0.8, 18, 0, 0, TAU);
        ctx.fill();
      }
      const groups: Array<[string, string]> = [
        [t(s.lang, 'best'), this.num(s.best)],
        [t(s.lang, 'starsTotal'), this.num(s.totalStars)],
        [t(s.lang, 'stamps'), this.num(s.stamps)],
      ];
      const centers = [180, 360, 540];
      groups.forEach(([lab, val], i) => {
        this.spaced(ctx, lab, centers[i], sy + 6, 15, 800, C.muted, 1.4);
        this.goldLabel(ctx, val, centers[i], sy + 32, 27, 800, 'center');
      });
    }
    ctx.fillStyle = 'rgba(230, 197, 126, 0.18)';
    ctx.fillRect(x + padX, y + 284, w - padX * 2, 1.2);

    // ---- shop: the two special bubbles, bought with coins
    const shopY = y + 300;
    const innerW = w - padX * 2;
    const bw = (innerW - 14) / 2;
    const bh = 78;
    for (const [i, kind] of (['bomb', 'rainbow'] as const).entries()) {
      const bx = x + padX + i * (bw + 14);
      const r: Rect = { x: bx, y: shopY, w: bw, h: bh };
      const id = kind === 'bomb' ? 'buyBomb' : 'buyRainbow';
      const price = kind === 'bomb' ? BOMB_PRICE : RAINBOW_PRICE;
      const count = kind === 'bomb' ? s.bomb : s.rainbow;
      const can = s.coins >= price;
      this.hits.push({ id, kind: 'rect', x: r.x, y: r.y, w: r.w, h: r.h, r: 0 });
      const sp = this.spring(id);
      const bx2 = bx + bw / 2;
      const by2 = shopY + bh / 2;
      ctx.save();
      ctx.translate(bx2, by2);
      ctx.scale(sp.value, sp.value);
      ctx.translate(-bx2, -by2);
      ctx.globalAlpha *= can ? 1 : 0.5;
      this.chip(ctx, r, 26, 'rgba(22, 14, 42, 0.7)', 'rgba(230, 197, 126, 0.36)');
      if (kind === 'bomb') drawBombOrb(ctx, bx + 42, by2 + 3, 18, this.time);
      else drawRainbowOrb(ctx, bx + 42, by2, 18, this.time);
      this.goldLabel(ctx, String(count), bx + 74, by2 + 1, 28, 800, 'left');
      this.iconCoin(ctx, bx + bw - 84, by2, 11);
      this.label(ctx, String(price), bx + bw - 66, by2 + 1, 23, 800, '#F3D58E');
      ctx.restore();
    }

    // ---- shop hint
    this.label(ctx, t(s.lang, 'shopHint'), 360, shopY + bh + 26, 18, 500, C.muted, 'center');

    // ---- close
    this.button(ctx, 'sheetClose', { x: x + padX, y: shopY + bh + 48, w: innerW, h: 72 }, {
      style: 'ghost',
      label: t(s.lang, 'close'),
      size: 24,
      radius: 24,
    });
    ctx.restore();

    // buy feedback ("코인이 부족해요") floats just above the sheet
    if (s.toast) this.drawToast(ctx, s, H, y - 44);
  }

  /** Character collection medallions (double-ring gold for unlocked, dim numbered for locked). */
  private drawMedallions(ctx: CanvasRenderingContext2D, cyc: number, step: number, s: UiState): void {
    const n = UNLOCKS.length;
    const x0 = 360 - ((n - 1) * step) / 2;
    for (let i = 0; i < n; i++) {
      const u = UNLOCKS[i];
      const on = s.unlocked.includes(u.char);
      const cx = x0 + i * step;
      if (on) {
        ctx.save();
        ctx.shadowColor = 'rgba(243, 213, 142, 0.55)';
        ctx.shadowBlur = 12;
        ctx.fillStyle = '#1C1238';
        ctx.beginPath();
        ctx.arc(cx, cyc, 24.5, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
      const body = ctx.createLinearGradient(0, cyc - 24, 0, cyc + 24);
      if (on) {
        body.addColorStop(0, '#40306F');
        body.addColorStop(0.55, '#251848');
        body.addColorStop(1, '#120C2A');
      } else {
        body.addColorStop(0, '#1E1538');
        body.addColorStop(1, '#0C071E');
      }
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.arc(cx, cyc, 24, 0, TAU);
      ctx.fill();
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cyc, 21.4, 0, TAU);
      ctx.clip();
      if (on) this.char(ctx, u.char, cx, cyc, 48);
      else this.char(ctx, u.char, cx, cyc, 44, 0.16);
      ctx.restore();
      if (!on) this.label(ctx, String(u.stage), cx, cyc + 1, 16, 800, 'rgba(251, 246, 236, 0.56)', 'center');
      ctx.save();
      if (on) {
        const ring = ctx.createLinearGradient(0, cyc - 24, 0, cyc + 24);
        ring.addColorStop(0, '#FBF0D2');
        ring.addColorStop(0.5, '#E6C57E');
        ring.addColorStop(1, '#B4883F');
        ctx.strokeStyle = ring;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(cx, cyc, 23.2, 0, TAU);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(251, 240, 210, 0.42)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(cx, cyc, 20.2, 0, TAU);
        ctx.stroke();
      } else {
        ctx.strokeStyle = 'rgba(230, 197, 126, 0.22)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(cx, cyc, 23.4, 0, TAU);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(251, 240, 210, 0.06)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(cx, cyc, 20, 0, TAU);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  /** Four-point curved sparkle. */
  private sparkle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.quadraticCurveTo(x, y, x, y + r);
    ctx.quadraticCurveTo(x, y, x - r, y);
    ctx.quadraticCurveTo(x, y, x, y - r);
    ctx.closePath();
    ctx.fill();
  }

  private iconChevron(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, r * 0.34);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x - r, y - r * 0.42);
    ctx.lineTo(x, y + r * 0.5);
    ctx.lineTo(x + r, y - r * 0.42);
    ctx.stroke();
    ctx.restore();
  }

  private iconClose(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, r * 0.3);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - r, y - r);
    ctx.lineTo(x + r, y + r);
    ctx.moveTo(x + r, y - r);
    ctx.lineTo(x - r, y + r);
    ctx.stroke();
    ctx.restore();
  }

  private iconGrid(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, r * 0.2);
    const cell = r * 0.72;
    const gap = r * 0.28;
    for (const dx of [-1, 1]) {
      for (const dy of [-1, 1]) {
        const ox = x + dx * (gap + cell / 2) - cell / 2;
        const oy = y + dy * (gap + cell / 2) - cell / 2;
        roundRect(ctx, ox, oy, cell, cell, cell * 0.28);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /** Letter-spaced centred text painted with a horizontal gradient (eyebrow). */
  private gradientSpaced(
    ctx: CanvasRenderingContext2D,
    str: string,
    cx: number,
    y: number,
    size: number,
    weight: number,
    spacing: number,
    colors: [string, string, string],
  ): void {
    ctx.save();
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    let total = 0;
    for (const ch of str) total += ctx.measureText(ch).width + spacing;
    total -= spacing;
    const x0 = cx - total / 2;
    const g = ctx.createLinearGradient(x0, 0, x0 + total, 0);
    g.addColorStop(0, colors[0]);
    g.addColorStop(0.55, colors[1]);
    g.addColorStop(1, colors[2]);
    ctx.fillStyle = g;
    let x = x0;
    for (const ch of str) {
      ctx.fillText(ch, x, y);
      x += ctx.measureText(ch).width + spacing;
    }
    ctx.restore();
  }


  /* ----------------------------------------------------------------- pause */

  private drawPause(ctx: CanvasRenderingContext2D, s: UiState, H: number): void {
    this.scrim(ctx, H, 0.74);
    const w = 560;
    const h = 468;
    const x = (720 - w) / 2;
    const y = (H - h) / 2;
    const k = easeOutBack(clamp01(this.enterT / 0.4));
    ctx.save();
    ctx.globalAlpha = clamp01(this.enterT / 0.16);
    ctx.translate(360, y + h / 2);
    ctx.scale(0.84 + 0.16 * k, 0.84 + 0.16 * k);
    ctx.translate(-360, -(y + h / 2));
    this.panel(ctx, x, y, w, h);
    this.goldLabel(ctx, t(s.lang, 'paused'), 360, y + 58, 40, 800, 'center');
    const bx = x + 50;
    const bw = w - 100;
    let by = y + 106;
    this.button(ctx, 'resume', { x: bx, y: by, w: bw, h: 74 }, { style: 'primary', label: t(s.lang, 'resume'), size: 27, radius: 22 });
    by += 88;
    this.button(ctx, 'pauseRestart', { x: bx, y: by, w: bw, h: 64 }, { style: 'ghost', label: t(s.lang, 'restart'), size: 23, radius: 20 });
    by += 76;
    this.button(ctx, 'pauseMain', { x: bx, y: by, w: bw, h: 64 }, { style: 'ghost', label: t(s.lang, 'main'), size: 23, radius: 20 });
    by += 86;
    const cw = (bw - 20) / 3;
    const chips: Array<[string, string, boolean]> = [
      ['sfx', `${t(s.lang, 'sfx')} ${t(s.lang, s.sfx ? 'on' : 'off')}`, s.sfx],
      ['bgm', `${t(s.lang, 'bgm')} ${t(s.lang, s.bgm ? 'on' : 'off')}`, s.bgm],
      ['langPause', s.lang === 'ko' ? 'EN' : 'KO', true],
    ];
    chips.forEach(([id, text, on], i) => {
      this.button(ctx, id, { x: bx + i * (cw + 10), y: by, w: cw, h: 48 }, {
        style: 'chip',
        label: text,
        size: 17,
        radius: 22,
        dim: !on,
      });
    });
    ctx.restore();
  }

  /* -------------------------------------------------------------- game over */

  private drawOver(ctx: CanvasRenderingContext2D, s: UiState, H: number): void {
    this.scrim(ctx, H, 0.78);
    const o = s.over;
    const w = 560;
    const h = 448;
    const x = (720 - w) / 2;
    const y = (H - h) / 2;
    const k = easeOutBack(clamp01(this.enterT / 0.4));
    ctx.save();
    ctx.globalAlpha = clamp01(this.enterT / 0.16);
    ctx.translate(360, y + h / 2);
    ctx.scale(0.84 + 0.16 * k, 0.84 + 0.16 * k);
    ctx.translate(-360, -(y + h / 2));
    this.panel(ctx, x, y, w, h);
    this.label(ctx, t(s.lang, 'gameOver'), 360, y + 58, 40, 800, '#F6CFD4', 'center', 1, 'rgba(30,8,12,0.55)');
    if (o?.record) {
      const pk = easeOutBack(clamp01((this.enterT - 0.12) / 0.34));
      ctx.save();
      ctx.translate(360, y + 112);
      ctx.scale(pk, pk);
      const g = ctx.createLinearGradient(0, -20, 0, 20);
      g.addColorStop(0, '#FDF3D6');
      g.addColorStop(0.55, '#E6C57E');
      g.addColorStop(1, '#C49B55');
      roundRect(ctx, -90, -20, 180, 40, 20);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = 'rgba(31, 17, 51, 0.4)';
      ctx.stroke();
      this.label(ctx, t(s.lang, 'newRecord'), 0, 1, 20, 900, LUXE.plumInk, 'center');
      ctx.restore();
    }
    // stat grid
    const gw = w - 100;
    const bw = (gw - 12) / 2;
    const stats: Array<[string, string]> = [
      [t(s.lang, 'finalScore'), o?.score ?? '0'],
      [t(s.lang, 'reached'), o?.stageLine ?? '1'],
    ];
    stats.forEach(([lab, val], i) => {
      const bx = x + 50 + i * (bw + 12);
      ctx.save();
      ctx.shadowColor = 'rgba(2, 1, 8, 0.4)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 3;
      roundRect(ctx, bx, y + 152, bw, 82, 18);
      ctx.fillStyle = 'rgba(22, 14, 42, 0.62)';
      ctx.fill();
      ctx.restore();
      roundRect(ctx, bx + 0.6, y + 152.6, bw - 1.2, 80.8, 17.4);
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = 'rgba(230, 197, 126, 0.30)';
      ctx.stroke();
      this.label(ctx, lab, bx + bw / 2, y + 174, 15, 700, C.muted, 'center');
      this.goldLabel(ctx, val, bx + bw / 2, y + 206, 26, 800, 'center');
    });
    const bx = x + 50;
    const bwid = w - 100;
    this.button(ctx, 'overRestart', { x: bx, y: y + 256, w: bwid, h: 74 }, { style: 'primary', label: t(s.lang, 'restart'), size: 27, radius: 22 });
    this.button(ctx, 'overMain', { x: bx, y: y + 346, w: bwid, h: 64 }, { style: 'ghost', label: t(s.lang, 'main'), size: 23, radius: 20 });
    ctx.restore();
  }

  /* ------------------------------------------------------------ stage clear */

  private drawClear(ctx: CanvasRenderingContext2D, s: UiState, H: number): void {
    const c = s.clear;
    if (!c) return;
    this.scrim(ctx, H, 0.8);
    const w = 620;
    const x = (720 - w) / 2;

    const bodyLines = this.wrap(ctx, c.body, w - 70, 19, 500);
    const rewardText = c.reward.join('   ·   ');
    const rewardLines = this.wrap(ctx, rewardText, w - 70, 19, 700);
    const reasonFits = this.fit(ctx, c.reason, 300, 20, 700);
    const reasonH = 92;
    const rewardH = 26 + rewardLines.length * 26 + 16;

    let h = 26;
    h += reasonH + 14;
    h += 50 + 10;
    if (c.grand) h += 42 + 10;
    h += 26 + 8;
    if (c.unlockedChar) h += 96 + 10;
    if (c.nextUnlock) h += 60 + 10;
    h += 98 + 10;
    h += bodyLines.length * 26 + 12;
    h += 80 + 12;
    h += rewardH + 10;
    if (c.gauge) h += 26 + 8;
    h += 80 + 10 + 64;
    h += 20;

    const y = Math.max(this.safeTop + 10, (H - h) / 2);
    const k = easeOutBack(clamp01(this.enterT / 0.42));
    const kick = this.kickT < 0.6 ? Math.sin(this.kickT * 52) * Math.exp(-this.kickT * 14) * 7 : 0;

    ctx.save();
    ctx.globalAlpha = clamp01(this.enterT / 0.16);
    ctx.translate(360, y + h / 2 + kick);
    ctx.scale(0.84 + 0.16 * k, 0.84 + 0.16 * k);
    ctx.translate(-360, -(y + h / 2));
    this.panel(ctx, x, y, w, h, c.grand);

    let cy = y + 26;
    const st = (i: number) => clamp01((this.enterT - 0.08 - i * 0.03) / 0.24);

    // ---- reason box ("why the stage ended", first and big)
    {
      const a = st(0);
      ctx.save();
      ctx.globalAlpha *= a;
      const rx = x + 24;
      const rw = w - 48;
      const g = ctx.createLinearGradient(0, cy, 0, cy + reasonH);
      g.addColorStop(0, 'rgba(230, 197, 126, 0.16)');
      g.addColorStop(1, 'rgba(120, 86, 38, 0.08)');
      roundRect(ctx, rx, cy, rw, reasonH, 18);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = 'rgba(230, 197, 126, 0.46)';
      ctx.stroke();
      this.label(ctx, t(s.lang, 'reasonDone'), rx + 16, cy + 28, 15, 800, 'rgba(243, 213, 142, 0.82)');
      this.label(ctx, reasonFits, rx + rw - 16, cy + 29, 20, 700, C.text, 'right');
      this.label(ctx, t(s.lang, 'shotBonusLabel'), rx + 16, cy + 66, 15, 800, 'rgba(243, 213, 142, 0.82)');
      this.goldLabel(ctx, c.shotBonus, rx + rw - 16, cy + 67, 21, 800, 'right');
      ctx.restore();
      cy += reasonH + 14;
    }

    // ---- title
    if (c.grand) {
      this.goldLabel(ctx, c.title, 360, cy + 26, 40, 900, 'center', st(1));
    } else {
      this.label(ctx, c.title, 360, cy + 26, 40, 900, C.text, 'center', st(1), 'rgba(12, 6, 24, 0.62)');
    }
    cy += 50 + 10;

    // ---- grand badge
    if (c.grand) {
      const gk = easeOutBack(clamp01((this.enterT - 0.2) / 0.36));
      ctx.save();
      ctx.translate(360, cy + 21);
      ctx.scale(gk, gk);
      ctx.globalAlpha *= clamp01((this.enterT - 0.16) / 0.2);
      const g = ctx.createLinearGradient(0, -21, 0, 21);
      g.addColorStop(0, '#FDF3D6');
      g.addColorStop(0.6, '#E6C57E');
      g.addColorStop(1, '#C49B55');
      roundRect(ctx, -150, -21, 300, 42, 21);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = 'rgba(31, 17, 51, 0.4)';
      ctx.stroke();
      this.label(ctx, t(s.lang, 'grandClear'), 0, 1, 22, 900, LUXE.plumInk, 'center');
      ctx.restore();
      cy += 42 + 10;
    }

    // ---- stage line
    this.label(ctx, c.stageLine, 360, cy + 12, 18, 700, 'rgba(251, 246, 236, 0.7)', 'center', st(2));
    cy += 26 + 8;

    // ---- NEW CHARACTER: the unlock this clear just handed out
    if (c.unlockedChar) {
      const uk = easeOutBack(clamp01((this.enterT - 0.16) / 0.4));
      const ux = x + 30;
      const uw = w - 60;
      const uh = 96;
      ctx.save();
      ctx.globalAlpha *= clamp01((this.enterT - 0.12) / 0.2);
      ctx.translate(360, cy + uh / 2);
      ctx.scale(0.8 + 0.2 * uk, 0.8 + 0.2 * uk);
      ctx.translate(-360, -(cy + uh / 2));
      const pulse = 0.6 + 0.4 * Math.abs(Math.sin(this.time * 3.6));
      const g = ctx.createLinearGradient(0, cy, 0, cy + uh);
      g.addColorStop(0, 'rgba(230, 197, 126, 0.22)');
      g.addColorStop(1, 'rgba(120, 86, 38, 0.08)');
      roundRect(ctx, ux, cy, uw, uh, 22);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = `rgba(230, 197, 126, ${0.5 + 0.35 * pulse})`;
      ctx.stroke();
      // portrait with a gold double-ring medallion halo
      ctx.save();
      ctx.shadowColor = 'rgba(243, 213, 142, 0.9)';
      ctx.shadowBlur = 18 * pulse;
      ctx.beginPath();
      ctx.arc(ux + 56, cy + uh / 2, 36, 0, TAU);
      ctx.fillStyle = 'rgba(30, 18, 58, 0.92)';
      ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.arc(ux + 56, cy + uh / 2, 34, 0, TAU);
      ctx.clip();
      this.char(ctx, c.unlockedChar.char, ux + 56, cy + uh / 2, 76);
      ctx.restore();
      const ur = ctx.createLinearGradient(0, cy + uh / 2 - 36, 0, cy + uh / 2 + 36);
      ur.addColorStop(0, '#FBF0D2');
      ur.addColorStop(0.5, '#E6C57E');
      ur.addColorStop(1, '#B4883F');
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = ur;
      ctx.beginPath();
      ctx.arc(ux + 56, cy + uh / 2, 36, 0, TAU);
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(251, 240, 210, 0.4)';
      ctx.beginPath();
      ctx.arc(ux + 56, cy + uh / 2, 31.5, 0, TAU);
      ctx.stroke();
      this.spaced(ctx, t(s.lang, 'newUnlock'), ux + 110, cy + 30, 15, 800, C.gold1, 1.4, 1, true);
      this.label(ctx, this.fit(ctx, c.unlockedChar.name, uw - 130, 30, 900), ux + 110, cy + 64, 30, 900, C.text, 'left', 1, 'rgba(12, 6, 24, 0.6)');
      ctx.restore();
      cy += uh + 10;
    }

    // ---- NEXT: the next character waiting ahead
    if (c.nextUnlock) {
      const nk = easeOutCubic(clamp01((this.enterT - 0.3) / 0.32));
      const pw = w - 100;
      const px = x + 50;
      const ph = 60;
      ctx.save();
      ctx.globalAlpha *= nk;
      ctx.translate(0, (1 - nk) * 14);
      this.chip(ctx, { x: px, y: cy, w: pw, h: ph }, 30, 'rgba(16, 10, 34, 0.78)', 'rgba(230, 197, 126, 0.4)');
      // dashed gold ring around the teased portrait
      ctx.save();
      ctx.beginPath();
      ctx.arc(px + 34, cy + ph / 2, 23, 0, TAU);
      ctx.clip();
      this.char(ctx, c.nextUnlock.char, px + 34, cy + ph / 2, 50, 0.9);
      ctx.restore();
      ctx.save();
      ctx.setLineDash([6, 5]);
      ctx.lineDashOffset = -this.time * 14;
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = 'rgba(243, 213, 142, 0.9)';
      ctx.beginPath();
      ctx.arc(px + 34, cy + ph / 2, 24, 0, TAU);
      ctx.stroke();
      ctx.restore();
      this.label(ctx, t(s.lang, 'nextUnlockLabel'), px + 68, cy + 19, 14, 800, 'rgba(243, 213, 142, 0.8)');
      const teaser = `${c.nextUnlock.name} · ${t(s.lang, 'stage')} ${c.nextUnlock.stage}`;
      this.label(ctx, this.fit(ctx, teaser, pw - 92, 22, 800), px + 68, cy + 40, 22, 800, C.gold1);
      ctx.restore();
      cy += ph + 10;
    }

    // ---- three stars, slammed one beat apart ("쾅! 쾅! 쾅!")
    {
      const sy = cy + 49;
      const xs = [360 - 104, 360, 360 + 104];
      for (let i = 0; i < 3; i++) {
        const cx = xs[i];
        const lit = i < c.stars;
        // empty socket
        ctx.save();
        ctx.globalAlpha = 0.9;
        starPath(ctx, cx, sy, 36, 5);
        ctx.fillStyle = 'rgba(251, 246, 236, 0.07)';
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = 'rgba(230, 197, 126, 0.26)';
        ctx.stroke();
        ctx.restore();
        if (!lit) continue;
        const start = 0.34 + i * 0.3;
        const a = clamp01((this.enterT - start) / 0.46);
        if (a <= 0) continue;
        if (this.stampedCount <= i) {
          this.stampedCount = i + 1;
          this.kickT = 0;
          this.onStamp?.(i);
        }
        const drop = (1 - easeOutCubic(clamp01(a / 0.7))) * -86;
        const pop = 0.55 + 0.5 * easeOutBack(clamp01(a / 0.55));
        const rot = (1 - easeOutCubic(clamp01(a / 0.7))) * -0.4;
        // burst ring
        const rp = clamp01((this.enterT - start) / 0.52);
        if (rp < 1) {
          ctx.save();
          ctx.globalAlpha = (1 - rp) * 0.9;
          ctx.strokeStyle = '#F3D58E';
          ctx.lineWidth = 5 * (1 - rp) + 1;
          ctx.beginPath();
          ctx.arc(cx, sy, 22 + easeOutCubic(rp) * 74, 0, TAU);
          ctx.stroke();
          ctx.restore();
        }
        ctx.save();
        ctx.translate(cx, sy + drop);
        ctx.rotate(rot);
        ctx.scale(pop, pop);
        this.iconStar(ctx, 0, 0, 40, c.grand ? '#FBF0D2' : '#F3D58E', true);
        ctx.restore();
        // "쾅!" word floating up
        if (a < 1) {
          const wk = clamp01(a / 0.9);
          ctx.save();
          ctx.globalAlpha = clamp01(a * 4) * (1 - wk);
          this.label(ctx, t(s.lang, 'stampWord'), cx + 4, sy - 44 - easeOutCubic(wk) * 24, 22, 900, '#fff6d6', 'center', 1, 'rgba(120,70,0,0.8)');
          ctx.restore();
        }
      }
      cy += 98 + 10;
    }

    // ---- body
    bodyLines.forEach((line, i) => {
      this.label(ctx, line, 360, cy + 12 + i * 26, 19, 500, C.muted, 'center', st(3));
    });
    cy += bodyLines.length * 26 + 12;

    // ---- stat grid
    {
      const gw = w - 48;
      const bw = (gw - 20) / 3;
      const stats: Array<[string, string]> = [
        [t(s.lang, 'score'), c.score],
        [t(s.lang, 'bonus'), c.bonus],
        [t(s.lang, 'starsTotal'), c.starTotal],
      ];
      const a = st(4);
      ctx.save();
      ctx.globalAlpha *= a;
      stats.forEach(([lab, val], i) => {
        const bx = x + 24 + i * (bw + 10);
        roundRect(ctx, bx, cy, bw, 80, 16);
        ctx.fillStyle = 'rgba(22, 14, 42, 0.60)';
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = 'rgba(230, 197, 126, 0.24)';
        ctx.stroke();
        this.label(ctx, lab, bx + bw / 2, cy + 22, 14, 700, C.muted, 'center');
        const vs = this.fit(ctx, val, bw - 16, 24, 800) === val ? 24 : 19;
        this.goldLabel(ctx, val, bx + bw / 2, cy + 54, vs, 800, 'center');
      });
      ctx.restore();
      cy += 80 + 12;
    }

    // ---- reward line
    {
      const a = st(5);
      ctx.save();
      ctx.globalAlpha *= a;
      roundRect(ctx, x + 24, cy, w - 48, rewardH, 16);
      ctx.fillStyle = 'rgba(230, 197, 126, 0.10)';
      ctx.fill();
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = 'rgba(230, 197, 126, 0.34)';
      ctx.stroke();
      this.label(ctx, t(s.lang, 'rewardLabel'), 360, cy + 20, 15, 800, 'rgba(243, 213, 142, 0.9)', 'center');
      rewardLines.forEach((line, i) => this.label(ctx, line, 360, cy + 46 + i * 26, 19, 700, C.gold1, 'center'));
      ctx.restore();
      cy += rewardH + 10;
    }

    // ---- gauge text
    if (c.gauge) {
      this.label(ctx, c.gauge, 360, cy + 13, 16, 700, 'rgba(251, 246, 236, 0.62)', 'center', st(6));
      cy += 26 + 8;
    }

    // ---- buttons
    this.button(ctx, 'nextStage', { x: x + 40, y: cy, w: w - 80, h: 78 }, {
      style: 'primary',
      label: c.nextLabel,
      size: 28,
      radius: 24,
    });
    cy += 80 + 10;
    this.button(ctx, 'clearMenu', { x: x + 40, y: cy, w: w - 80, h: 64 }, {
      style: 'ghost',
      label: t(s.lang, 'main'),
      size: 23,
      radius: 20,
    });

    ctx.restore();
  }

  /* ---------------------------------------------------------------- rotate */

  private drawRotate(ctx: CanvasRenderingContext2D, s: UiState, H: number): void {
    ctx.save();
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, LUXE.bgAura);
    bg.addColorStop(0.55, LUXE.bgMid);
    bg.addColorStop(1, LUXE.bgEdge);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 720, H);
    ctx.strokeStyle = C.gold1;
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(360, H * 0.42, 40, -1.1, 2.4);
    ctx.stroke();
    tri(ctx, 398, H * 0.42 - 28, 16, 1.3);
    this.label(ctx, t(s.lang, 'rotate'), 360, H * 0.42 + 90, 26, 700, C.gold1, 'center');
    ctx.restore();
    void s;
  }
}

/* ---------------------------------------------------------------- helpers */

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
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

function tri(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, dir: number): void {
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
