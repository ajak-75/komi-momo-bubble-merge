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

import { BOMB_PRICE, COLOR_ORDER, RAINBOW_PRICE, type CharId } from './core/config';
import type { MissionKind } from './core/missions';
import { UNLOCKS } from './core/unlocks';
import type { ColorId, SpecialKind } from './core/types';
import { t } from './i18n';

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

const C = {
  text: '#f9f4ff',
  muted: '#b6aed2',
  gold1: '#ffe9b0',
  gold2: '#f6c667',
  gold3: '#c98f2c',
  goldDeep: '#7a4d0c',
  pink: '#ff8cc8',
  mint: '#7be0c0',
  sky: '#9ad8ff',
  red: '#ff8f8f',
  ink: '#120a26',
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

  attach(bank: SpriteBank): void {
    this.sprites = bank;
  }

  setSafeTop(worldUnits: number): void {
    this.safeTop = Math.max(0, worldUnits);
  }

  setLandscape(on: boolean): void {
    this.landscape = on;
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
    }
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
    fill = 'rgba(255,255,255,0.07)',
    border = 'rgba(255,226,180,0.24)',
  ): void {
    ctx.save();
    roundRect(ctx, r.x, r.y, r.w, r.h, radius);
    ctx.fillStyle = fill;
    ctx.fill();
    // top bevel highlight
    const hi = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
    hi.addColorStop(0, 'rgba(255,255,255,0.12)');
    hi.addColorStop(0.45, 'rgba(255,255,255,0.02)');
    hi.addColorStop(1, 'rgba(0,0,0,0.10)');
    ctx.fillStyle = hi;
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = border;
    ctx.stroke();
    ctx.restore();
  }

  private panel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, grand = false): void {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.62)';
    ctx.shadowBlur = 34;
    ctx.shadowOffsetY = 16;
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    if (grand) {
      g.addColorStop(0, 'rgba(96, 66, 26, 0.97)');
      g.addColorStop(0.6, 'rgba(56, 34, 46, 0.98)');
      g.addColorStop(1, 'rgba(26, 14, 38, 0.985)');
    } else {
      g.addColorStop(0, 'rgba(48, 33, 92, 0.97)');
      g.addColorStop(0.55, 'rgba(30, 20, 62, 0.98)');
      g.addColorStop(1, 'rgba(16, 10, 36, 0.985)');
    }
    roundRect(ctx, x, y, w, h, 34);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.restore();
    // inner top highlight + rim
    ctx.save();
    roundRect(ctx, x, y, w, h, 34);
    ctx.lineWidth = 2;
    ctx.strokeStyle = grand ? 'rgba(255,214,120,0.55)' : 'rgba(255,226,180,0.22)';
    ctx.stroke();
    roundRect(ctx, x + 3, y + 3, w - 6, h - 6, 31);
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.stroke();
    const hi = ctx.createLinearGradient(0, y, 0, y + 60);
    hi.addColorStop(0, 'rgba(255,255,255,0.10)');
    hi.addColorStop(1, 'rgba(255,255,255,0)');
    roundRect(ctx, x + 4, y + 4, w - 8, 60, 30);
    ctx.fillStyle = hi;
    ctx.fill();
    ctx.restore();
  }

  private scrim(ctx: CanvasRenderingContext2D, H: number, a: number): void {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, `rgba(14, 8, 34, ${a + 0.06})`);
    g.addColorStop(0.5, `rgba(7, 4, 18, ${a})`);
    g.addColorStop(1, `rgba(5, 2, 12, ${Math.min(0.96, a + 0.08)})`);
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

  private iconStar(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill = '#ffd479', glow = false): void {
    ctx.save();
    if (glow) {
      ctx.shadowColor = 'rgba(255,190,80,0.85)';
      ctx.shadowBlur = r * 1.6;
    }
    const g = ctx.createLinearGradient(x, y - r, x, y + r);
    g.addColorStop(0, '#fff6d6');
    g.addColorStop(0.5, fill);
    g.addColorStop(1, '#d9942f');
    ctx.fillStyle = g;
    starPath(ctx, x, y + r * 0.06, r, 5);
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, r * 0.14);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(110,64,8,0.75)';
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
    ctx.fillStyle = on ? C.gold1 : 'rgba(214,202,245,0.55)';
    ctx.strokeStyle = on ? C.gold1 : 'rgba(214,202,245,0.55)';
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
      // skirt gives the button depth; it shortens while pressed
      const lift = pressed ? 3 : 7;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = 22;
      ctx.shadowOffsetY = 12;
      roundRect(ctx, r.x, r.y + lift, r.w, r.h, radius);
      ctx.fillStyle = '#a86a1e';
      ctx.fill();
      ctx.restore();
      const g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
      g.addColorStop(0, '#fff0b8');
      g.addColorStop(0.5, '#f7c35d');
      g.addColorStop(1, '#dd9a2f');
      roundRect(ctx, r.x, r.y, r.w, r.h, radius);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = 'rgba(255,250,220,0.75)';
      ctx.stroke();
      const hi = ctx.createLinearGradient(0, r.y, 0, r.y + r.h * 0.5);
      hi.addColorStop(0, 'rgba(255,255,255,0.6)');
      hi.addColorStop(1, 'rgba(255,255,255,0)');
      roundRect(ctx, r.x + 6, r.y + 4, r.w - 12, r.h * 0.46, radius);
      ctx.fillStyle = hi;
      ctx.fill();
    } else if (o.style === 'ghost') {
      const lift = pressed ? 2 : 5;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 16;
      ctx.shadowOffsetY = 8;
      roundRect(ctx, r.x, r.y + lift, r.w, r.h, radius);
      ctx.fillStyle = '#150d2e';
      ctx.fill();
      ctx.restore();
      const g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
      g.addColorStop(0, 'rgba(74, 54, 128, 0.95)');
      g.addColorStop(1, 'rgba(38, 26, 76, 0.96)');
      roundRect(ctx, r.x, r.y, r.w, r.h, radius);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(255,226,180,0.34)';
      ctx.stroke();
      const hi = ctx.createLinearGradient(0, r.y, 0, r.y + r.h * 0.5);
      hi.addColorStop(0, 'rgba(255,255,255,0.16)');
      hi.addColorStop(1, 'rgba(255,255,255,0)');
      roundRect(ctx, r.x + 4, r.y + 3, r.w - 8, r.h * 0.48, radius);
      ctx.fillStyle = hi;
      ctx.fill();
    } else {
      const view = this.spring(`${id}:view`);
      this.chip(ctx, r, radius, view.value < 0.995 ? 'rgba(255,214,120,0.16)' : 'rgba(255,255,255,0.07)', 'rgba(255,226,180,0.3)');
    }

    if (o.glow) {
      const pulse = 0.55 + 0.45 * Math.abs(Math.sin(this.time * 4.2));
      roundRect(ctx, r.x - 5, r.y - 5, r.w + 10, r.h + 10, radius + 4);
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = `rgba(150,238,255,${0.55 * pulse})`;
      ctx.stroke();
    }

    const color = o.style === 'primary' ? '#2a1400' : o.style === 'chip' ? C.gold1 : C.gold1;
    const size = o.size ?? 26;
    ctx.save();
    ctx.font = `800 ${size}px ${FONT}`;
    const textW = o.label ? ctx.measureText(o.label).width : 0;
    ctx.restore();
    const iconSize = Math.min(r.h * 0.5, size * 0.9);
    const iconGap = o.label && o.icon ? 10 : 0;
    const contentW = (o.icon ? iconSize : 0) + (o.icon && o.label ? iconGap : 0) + textW;
    let tx = cx - contentW / 2;
    if (o.icon) {
      const ix = tx + iconSize / 2;
      o.icon(ctx, ix, cy - (o.sub ? 6 : 0), iconSize / 2);
      tx += iconSize + iconGap;
    }
    if (o.label) {
      const col = o.style === 'primary' ? color : C.gold1;
      this.label(ctx, o.label, o.spacing ? tx : tx, cy - (o.sub ? 6 : 0) - (o.spacing ? 0 : 0) + 1, size, 800, col, 'left', 1, o.style === 'primary' ? 'rgba(120,64,0,0.35)' : undefined);
    }
    if (o.sub) {
      this.label(ctx, o.sub, cx, cy + size * 0.72, 15, 700, 'rgba(214,202,245,0.8)', 'center');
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
    // shadow
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 5;
    ctx.fillStyle = '#140c2c';
    ctx.beginPath();
    ctx.arc(0, 3, r, 0, TAU);
    ctx.fill();
    ctx.restore();
    const g = ctx.createLinearGradient(0, -r, 0, r);
    g.addColorStop(0, '#4c3884');
    g.addColorStop(0.55, '#2d1f58');
    g.addColorStop(1, '#180f34');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = opts.ring ?? 'rgba(255,226,180,0.42)';
    ctx.beginPath();
    ctx.arc(0, 0, r - 1.2, 0, TAU);
    ctx.stroke();
    const gl = ctx.createLinearGradient(0, -r, 0, 0);
    gl.addColorStop(0, 'rgba(255,255,255,0.22)');
    gl.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gl;
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.42, r * 0.7, r * 0.44, 0, 0, TAU);
    ctx.fill();
    icon(ctx, 0, 0, r * 0.62);
    if (opts.glow) {
      const pulse = 0.5 + 0.5 * Math.abs(Math.sin(this.time * 5));
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = `rgba(150,238,255,${0.4 + 0.5 * pulse})`;
      ctx.beginPath();
      ctx.arc(0, 0, r + 6, 0, TAU);
      ctx.stroke();
    }
    if (opts.badge !== undefined) {
      const bx = r * 0.74;
      const by = r * 0.74;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 2;
      roundRect(ctx, bx - 16, by - 12, 32, 24, 12);
      ctx.fillStyle = '#ffd479';
      ctx.fill();
      ctx.restore();
      this.label(ctx, opts.badge, bx, by + 0.5, 16, 900, '#2a1400', 'center');
    }
    ctx.restore();
  }

  /* ------------------------------------------------------------------- hud */

  private drawHud(ctx: CanvasRenderingContext2D, s: UiState, dt: number): void {
    const top = this.safeTop;
    const H = HUD_H + top;
    const row1 = top + 33;
    const row2 = top + 88;

    ctx.save();
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(30, 18, 64, 0.985)');
    g.addColorStop(0.68, 'rgba(19, 11, 42, 0.965)');
    g.addColorStop(1, 'rgba(12, 7, 28, 0.90)');
    ctx.fillStyle = g;
    roundRect(ctx, -2, -34, 724, H + 26, 30);
    ctx.fill();
    const sheen = ctx.createLinearGradient(0, 0, 0, top + 42);
    sheen.addColorStop(0, 'rgba(255,255,255,0.08)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, 720, top + 42);
    ctx.fillStyle = 'rgba(255,220,160,0.30)';
    ctx.fillRect(0, H - 3, 720, 2);
    ctx.fillStyle = 'rgba(255,220,160,0.10)';
    ctx.fillRect(0, H - 6, 720, 2);
    const sh = ctx.createLinearGradient(0, H, 0, H + 26);
    sh.addColorStop(0, 'rgba(4,2,12,0.45)');
    sh.addColorStop(1, 'rgba(4,2,12,0)');
    ctx.fillStyle = sh;
    ctx.fillRect(0, H, 720, 26);
    ctx.restore();

    // ---- row 1: stage · name · coins · stars · tension · sound · pause
    const pill: Rect = { x: 12, y: top + 10, w: 88, h: 46 };
    this.chip(ctx, pill, 16, 'rgba(255,255,255,0.075)', 'rgba(255,226,180,0.3)');
    const wn = this.measure(ctx, String(s.level), 29, 800);
    const wm = this.measure(ctx, `/${s.totalStages}`, 15, 700);
    const tx = pill.x + (pill.w - (wn + 3 + wm)) / 2;
    this.label(ctx, String(s.level), tx, row1 + 1, 29, 800, C.gold1, 'left', 1, 'rgba(40,18,0,0.5)');
    this.label(ctx, `/${s.totalStages}`, tx + wn + 3, row1 + 6, 15, 700, 'rgba(214,202,245,0.7)', 'left');
    this.label(ctx, this.fit(ctx, s.stageName, 150, 22, 700), 110, row1, 22, 700, '#ece5ff');

    // coin chip
    const coin: Rect = { x: 266, y: top + 13, w: 92, h: 40 };
    this.chip(ctx, coin, 20, 'rgba(255,214,120,0.12)', 'rgba(255,214,120,0.34)');
    this.iconCoin(ctx, coin.x + 20, row1, 11);
    this.label(ctx, this.fit(ctx, this.num(s.coins), 54, 20, 800), coin.x + 36, row1 + 1, 20, 800, C.gold1);

    // star chip
    const star: Rect = { x: 364, y: top + 13, w: 80, h: 40 };
    this.chip(ctx, star, 20, 'rgba(255,255,255,0.06)', 'rgba(255,226,180,0.22)');
    this.iconStar(ctx, star.x + 20, row1, 11);
    this.label(ctx, this.fit(ctx, this.num(s.totalStars), 42, 20, 800), star.x + 36, row1 + 1, 20, 800, '#ffe6a8');

    // tension badge: the visible difficulty dial (forced-row timer)
    const badge: Rect = { x: 450, y: top + 13, w: 140, h: 40 };
    if (s.dropEvery <= 0) {
      this.chip(ctx, badge, 20, 'rgba(123,224,192,0.12)', 'rgba(123,224,192,0.46)');
      const txt = t(s.lang, 'safe');
      const tw = this.measure(ctx, txt, 20, 800);
      const startX = badge.x + (badge.w - (tw + 18)) / 2;
      ctx.save();
      ctx.fillStyle = '#7be0c0';
      ctx.shadowColor = 'rgba(123,224,192,0.8)';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(startX + 6, row1, 6, 0, TAU);
      ctx.fill();
      ctx.restore();
      this.label(ctx, txt, startX + 18, row1 + 1, 20, 800, '#b6ffd8');
    } else {
      const left = Math.max(0, s.shotsUntilRow);
      const warn = left <= 1;
      const mid = !warn && left <= Math.max(2, Math.ceil(s.dropEvery * 0.4));
      const tone = warn ? '255,123,143' : mid ? '255,192,106' : '255,214,120';
      const fill = warn ? `rgba(255,90,120,${0.16 + 0.10 * (1 + Math.sin(this.time * 9)) / 2})` : `rgba(${tone},0.13)`;
      this.chip(ctx, badge, 20, fill, `rgba(${tone},0.55)`);
      const pulse = warn ? 0.65 + 0.35 * Math.abs(Math.sin(this.time * 9)) : 1;
      const col = warn ? '#ffb3c0' : mid ? '#ffd39a' : C.gold1;
      if (left <= 0) {
        this.label(ctx, t(s.lang, 'dropNow'), badge.x + badge.w / 2, row1 + 1, 21, 900, col, 'center', pulse);
      } else {
        this.iconDrop(ctx, badge.x + 22, row1, 11, col);
        this.label(ctx, t(s.lang, 'dropLabel'), badge.x + 38, row1 + 1, 17, 800, col);
        this.label(ctx, String(left), badge.x + badge.w - 14, row1 + 1, 25, 900, col, 'right', pulse);
      }
    }

    // sound + pause circular buttons (row 1, right end)
    this.circleButton(ctx, 'sound', 610, row1, 22, (c, x, y, r) => this.iconSound(c, x, y, r, s.sfx), {
      ring: s.sfx ? 'rgba(255,226,180,0.42)' : 'rgba(214,202,245,0.25)',
    });
    this.circleButton(ctx, 'pause', 668, row1, 22, (c, x, y, r) => this.iconPause(c, x, y, r, C.gold1));

    // ---- row 2: mission · track · star-par chip · score
    const m = s.mission;
    if (m) {
      this.iconMission(ctx, m.kind, 30, row2, 13, m.done ? '#b6ffd8' : C.gold2);
      const countText = `${this.num(Math.min(m.have, m.goal))} / ${this.num(m.goal)}`;
      const cw = this.measure(ctx, countText, 21, 800);
      const lab = this.fit(ctx, m.label, Math.max(60, 228 - cw - 10), 21, 700);
      const lw = this.measure(ctx, lab, 21, 700);
      this.label(ctx, lab, 50, row2, 21, 700, '#e9e2fb');
      this.label(ctx, countText, 50 + lw + 10, row2 + 1, 21, 800, m.done ? '#b6ffd8' : C.gold1);

      const tr: Rect = { x: 300, y: row2 - 8, w: 150, h: 16 };
      ctx.save();
      roundRect(ctx, tr.x, tr.y, tr.w, tr.h, 8);
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = 'rgba(255,255,255,0.10)';
      ctx.stroke();
      const ratio = Math.max(0, Math.min(1, this.ratioSmooth));
      if (ratio > 0.005) {
        ctx.save();
        roundRect(ctx, tr.x, tr.y, tr.w, tr.h, 8);
        ctx.clip();
        const fg = ctx.createLinearGradient(tr.x, 0, tr.x + tr.w, 0);
        if (m.done) {
          fg.addColorStop(0, '#7be0c0');
          fg.addColorStop(1, '#b6ffd8');
        } else {
          fg.addColorStop(0, '#ffd479');
          fg.addColorStop(0.62, '#ff8cc8');
          fg.addColorStop(1, '#b598ff');
        }
        ctx.fillStyle = fg;
        roundRect(ctx, tr.x, tr.y, Math.max(16, tr.w * ratio), tr.h, 8);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        roundRect(ctx, tr.x + 3, tr.y + 2, Math.max(8, tr.w * ratio - 6), 4, 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }

    // "remaining shots for ★★★" chip
    const parLeft = Math.max(0, s.parLeft);
    const parOn = parLeft > 0;
    const par: Rect = { x: 458, y: row2 - 18, w: 110, h: 36 };
    this.chip(
      ctx,
      par,
      18,
      parOn ? 'rgba(255,214,120,0.10)' : 'rgba(255,255,255,0.045)',
      parOn ? 'rgba(255,214,120,0.32)' : 'rgba(255,255,255,0.12)',
    );
    this.iconStar(ctx, par.x + 18, row2, 10, parOn ? '#ffd479' : 'rgba(255,255,255,0.28)');
    this.label(
      ctx,
      t(s.lang, 'parTriple'),
      par.x + 31,
      row2 + 1,
      15,
      800,
      parOn ? 'rgba(255,233,176,0.9)' : 'rgba(214,202,245,0.4)',
    );
    this.label(
      ctx,
      String(parLeft),
      par.x + par.w - 12,
      row2 + 1,
      22,
      900,
      parOn ? C.gold1 : 'rgba(214,202,245,0.45)',
      'right',
    );

    // score
    this.label(ctx, this.num(s.score), 704, row2 + 1, 27, 800, C.gold1, 'right', 1, 'rgba(30,14,0,0.55)');

    void dt;
  }

  /* --------------------------------------------------------- field buttons */

  private drawFieldButtons(ctx: CanvasRenderingContext2D, s: UiState, worldH: number): void {
    this.drawTool(ctx, 'bomb', 48, worldH - 232, 34, 'momoGolfer', s.bomb, s.canBomb && s.bomb > 0, s.charged === 'bomb');
    this.drawTool(ctx, 'rainbow', 48, worldH - 148, 34, 'royal', s.rainbow, s.canRainbow && s.rainbow > 0, s.charged === 'rainbow');

    // swap button + the next-bubble tap zone beside the launcher
    const sx = 596 - 78;
    const sy = worldH - 96;
    this.hits.push({ id: 'swap', kind: 'circle', x: 596, y: sy, w: 0, h: 0, r: 52 });
    this.hits.push({ id: 'swap', kind: 'circle', x: sx, y: sy, w: 0, h: 0, r: 46 });
    ctx.save();
    const sp = this.spring('swap');
    ctx.translate(sx, sy);
    ctx.scale(sp.value, sp.value);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 5;
    ctx.fillStyle = '#140c2c';
    ctx.beginPath();
    ctx.arc(0, 3, 32, 0, TAU);
    ctx.fill();
    ctx.restore();
    const g = ctx.createLinearGradient(0, -32, 0, 32);
    g.addColorStop(0, '#4c3884');
    g.addColorStop(0.55, '#2d1f58');
    g.addColorStop(1, '#180f34');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 32, 0, TAU);
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = 'rgba(255,226,180,0.5)';
    ctx.beginPath();
    ctx.arc(0, 0, 30.8, 0, TAU);
    ctx.stroke();
    this.iconSwap(ctx, 0, 0, 26, '#ffd9a1');
    if (this.swapPulseT < 0.45) {
      const k = 1 - this.swapPulseT / 0.45;
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = `rgba(255,226,170,${0.85 * k})`;
      ctx.beginPath();
      ctx.arc(0, 0, 32 + (1 - k) * 24, 0, TAU);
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
    charId: CharId,
    count: number,
    usable: boolean,
    loaded: boolean,
  ): void {
    this.hits.push({ id, kind: 'circle', x: cx, y: cy, w: 0, h: 0, r: r + 6 });
    const sp = this.spring(id);
    const dim = count <= 0 || !usable;
    const breathe = usable && !loaded ? 1 + 0.025 * Math.sin(this.time * 3.4) : 1;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(sp.value * breathe, sp.value * breathe);
    ctx.globalAlpha *= dim ? 0.42 : 1;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 7;
    ctx.fillStyle = '#120a28';
    ctx.beginPath();
    ctx.arc(0, 4, r, 0, TAU);
    ctx.fill();
    ctx.restore();
    const g = ctx.createLinearGradient(0, -r, 0, r);
    g.addColorStop(0, '#4a3680');
    g.addColorStop(0.55, '#2d1f56');
    g.addColorStop(1, '#1a1136');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();

    // character portrait inside the button
    if (id === 'rainbow') {
      // sparkling rainbow halo behind the Royal Couple
      ctx.save();
      ctx.lineWidth = 4;
      for (let i = 0; i < 6; i++) {
        const a0 = this.time * 1.4 + (i / 6) * TAU;
        ctx.strokeStyle = ['#ff8cc8', '#ffd479', '#9bf0a0', '#7ad8ff', '#b598ff', '#ff9f7a'][i];
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        ctx.arc(0, 0, r - 4, a0, a0 + TAU / 6 - 0.28);
        ctx.stroke();
      }
      ctx.restore();
    }
    this.char(ctx, charId, 0, 1, r * 1.62);
    if (id === 'bomb') {
      const pulse = 0.6 + 0.4 * Math.abs(Math.sin(this.time * 6));
      ctx.save();
      ctx.lineWidth = 4;
      ctx.strokeStyle = `rgba(255,170,90,${0.75 * pulse})`;
      ctx.shadowColor = 'rgba(255,150,70,0.9)';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(0, 0, r - 2.5, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
    ctx.lineWidth = 2.8;
    ctx.strokeStyle = loaded ? 'rgba(150,238,255,0.95)' : id === 'rainbow' ? 'rgba(190,170,255,0.75)' : 'rgba(255,190,120,0.7)';
    ctx.beginPath();
    ctx.arc(0, 0, r - 1.5, 0, TAU);
    ctx.stroke();

    // count badge
    const bx = r * 0.74;
    const by = r * 0.74;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 2;
    roundRect(ctx, bx - 16, by - 12, 32, 24, 12);
    ctx.fillStyle = count > 0 ? '#ffd479' : '#6b6288';
    ctx.fill();
    ctx.restore();
    this.label(ctx, String(count), bx, by + 0.5, 16, 900, count > 0 ? '#2a1400' : '#e4ddf5', 'center');

    if (loaded) {
      const pulse = 0.5 + 0.5 * Math.abs(Math.sin(this.time * 5));
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = `rgba(150,238,255,${0.4 + 0.5 * pulse})`;
      ctx.beginPath();
      ctx.arc(0, 0, r + 6, 0, TAU);
      ctx.stroke();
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
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 12;
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, 'rgba(60, 42, 110, 0.97)');
    g.addColorStop(1, 'rgba(20, 12, 44, 0.97)');
    roundRect(ctx, x, y, w, h, 28);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.restore();
    roundRect(ctx, x, y, w, h, 28);
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = 'rgba(255,226,180,0.5)';
    ctx.stroke();
    const tk = easeOutCubic(clamp01((this.enterT - 0.06) / 0.3));
    this.label(ctx, b.title, 360, y + 42 - (1 - tk) * 12, 34, 800, '#b6ffd8', 'center', tk, 'rgba(10,30,20,0.5)');
    const bk = easeOutCubic(clamp01((this.enterT - 0.16) / 0.3));
    this.label(ctx, b.body, 360, y + 84 - (1 - bk) * 10, 24, 700, C.gold1, 'center', bk);
    ctx.restore();
  }

  private drawToast(ctx: CanvasRenderingContext2D, s: UiState, worldH: number): void {
    const toast = s.toast;
    if (!toast) return;
    if (toast.text !== this.toastKey) {
      this.toastKey = toast.text;
      this.toastT = 0;
    }
    this.toastT += 0.016;
    const inK = easeOutBack(clamp01(this.toastT / 0.28));
    const outK = clamp01(toast.left / 0.25);
    const y = worldH - 310;
    const w = Math.min(640, Math.max(240, this.measure(ctx, toast.text, 21, 700) + 64));
    ctx.save();
    ctx.globalAlpha = clamp01(this.toastT / 0.12) * outK;
    ctx.translate(360, y + (1 - inK) * 18);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 6;
    roundRect(ctx, -w / 2, -24, w, 48, 24);
    ctx.fillStyle = 'rgba(14, 8, 30, 0.9)';
    ctx.fill();
    ctx.restore();
    roundRect(ctx, -w / 2, -24, w, 48, 24);
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = 'rgba(255,226,180,0.3)';
    ctx.stroke();
    this.label(ctx, toast.text, 0, 1, 21, 700, '#ffeecb', 'center');
    ctx.restore();
  }

  /* ------------------------------------------------------------------ menu */

  private drawMenu(ctx: CanvasRenderingContext2D, s: UiState, H: number): void {
    const sc = ctx.createLinearGradient(0, 0, 0, H);
    sc.addColorStop(0, 'rgba(26, 15, 58, 0.90)');
    sc.addColorStop(0.55, 'rgba(15, 9, 36, 0.93)');
    sc.addColorStop(1, 'rgba(8, 4, 18, 0.96)');
    ctx.fillStyle = sc;
    ctx.fillRect(0, 0, 720, H);

    const top = this.safeTop;
    const enter = (i: number, back = false) => {
      const k = clamp01((this.enterT - 0.04 - i * 0.045) / 0.36);
      return {
        a: clamp01(k * 1.7),
        dy: (1 - easeOutCubic(k)) * 24,
        sc: back ? 0.88 + 0.12 * easeOutBack(k) : 1,
      };
    };

    // top chips
    {
      const e = enter(0);
      ctx.save();
      ctx.globalAlpha = e.a;
      this.button(ctx, 'lang', { x: 20, y: top + 16, w: 88, h: 46 }, {
        style: 'chip',
        label: s.lang === 'ko' ? 'EN' : 'KO',
        size: 21,
        radius: 23,
      });
      this.button(ctx, 'sound', { x: 720 - 20 - 196, y: top + 16, w: 196, h: 46 }, {
        style: 'chip',
        label: `${t(s.lang, s.sfx ? 'sfxOn' : 'sfxOff')}`,
        size: 20,
        radius: 23,
        dim: false,
      });
      ctx.restore();
    }

    // ---- measure the stack
    const howtoTexts = [t(s.lang, 'howTo1'), t(s.lang, 'howTo2'), t(s.lang, 'howTo3'), t(s.lang, 'howTo4')];
    const howtoRows = howtoTexts.map((txt) => this.wrap(ctx, txt, 536, 19.5, 500));
    const howtoH = 24 + howtoRows.reduce((a, lines) => a + lines.length * 27 + 12, 0) + 2;
    const logoH = 258;
    const roadH = 68;
    const statsH = 46;
    const collectH = 86;
    const walletH = 56;
    const hintH = 24;
    const playH = 86;
    const contH = 72;
    const aboutH = 24;
    const hasCont = s.canContinue;
    const gapCount = hasCont ? 11 : 10;
    const fixed = logoH + howtoH + roadH + statsH + collectH + walletH + hintH + playH + (hasCont ? contH : 0) + aboutH;
    const startTop = top + 84;
    const bottomPad = 16;
    const slack = Math.max(0, H - startTop - bottomPad - fixed);
    const gap = 12 + Math.max(0, Math.min(22, slack / gapCount - 12));
    let y = startTop + Math.max(0, Math.min(18, (slack - gap * gapCount) * 0.35));
    const pos: Record<string, number> = {};
    const place = (name: string, h: number) => {
      pos[name] = y;
      y += h + gap;
    };
    place('logo', logoH);
    place('howto', howtoH);
    place('road', roadH);
    place('stats', statsH);
    place('collect', collectH);
    place('wallet', walletH);
    place('hint', hintH);
    place('play', playH);
    if (hasCont) place('continue', contH);
    place('about', aboutH);

    // ---- logo block
    {
      const e = enter(1, true);
      const ly = pos.logo;
      ctx.save();
      ctx.globalAlpha = e.a;
      ctx.translate(0, e.dy);
      ctx.translate(360, ly + 54);
      ctx.scale(e.sc, e.sc);
      ctx.translate(-360, -(ly + 54));
      // KOMI & MOMO
      const parts: Array<[string, string, string]> = [
        ['KOMI', '#ffd0e6', 'rgba(255,120,190,0.55)'],
        [' & ', '#f6c667', 'rgba(246,192,90,0.45)'],
        ['MOMO', '#cde4ff', 'rgba(110,170,255,0.5)'],
      ];
      ctx.save();
      ctx.font = `900 76px ${FONT}`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      const widths = parts.map(([str]) => ctx.measureText(str).width);
      const totalW = widths.reduce((a, b) => a + b, 0);
      let px = 360 - totalW / 2;
      parts.forEach(([str, col, glow], i) => {
        ctx.save();
        ctx.lineWidth = 12;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(10,5,24,0.72)';
        ctx.strokeText(str, px, ly + 52);
        ctx.shadowColor = glow;
        ctx.shadowBlur = 26;
        const grad = ctx.createLinearGradient(0, ly + 16, 0, ly + 90);
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.45, col);
        grad.addColorStop(1, col);
        ctx.fillStyle = grad;
        ctx.fillText(str, px, ly + 52);
        ctx.restore();
        px += widths[i];
      });
      ctx.restore();
      // BUBBLE SHOOTER / 버블 슈터
      this.spaced(ctx, t(s.lang, 'title').toUpperCase(), 360, ly + 112, 24, 800, C.gold2, 5);
      // tagline
      const tag = this.wrap(ctx, t(s.lang, 'tagline'), 600, 21, 500);
      tag.forEach((line, i) => this.label(ctx, line, 360, ly + 148 + i * 27, 21, 500, C.muted, 'center'));
      // six bubbles bobbing
      const bobY = ly + 218;
      const n = COLOR_ORDER.length;
      const step = 72;
      const x0 = 360 - ((n - 1) * step) / 2;
      for (let i = 0; i < n; i++) {
        const bob = Math.sin(this.time * 2.2 + i * 0.55) * 5;
        const sz = 62 + Math.sin(this.time * 2.2 + i * 0.55) * 2;
        ctx.save();
        ctx.fillStyle = 'rgba(4,2,12,0.35)';
        ctx.beginPath();
        ctx.ellipse(x0 + i * step, bobY + 34, 24, 6, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
        this.bubbleImg(ctx, COLOR_ORDER[i], x0 + i * step, bobY + bob, sz);
      }
      ctx.restore();
    }

    // ---- how-to card
    {
      const e = enter(2);
      const hy = pos.howto;
      ctx.save();
      ctx.globalAlpha = e.a;
      ctx.translate(0, e.dy);
      this.chip(ctx, { x: 36, y: hy, w: 648, h: howtoH }, 22, 'rgba(255,255,255,0.055)', 'rgba(255,255,255,0.09)');
      let ry = hy + 20;
      howtoRows.forEach((lines, i) => {
        const cy = ry + 13;
        const g = ctx.createLinearGradient(0, cy - 13, 0, cy + 13);
        g.addColorStop(0, '#ffe9b0');
        g.addColorStop(1, '#c98f2c');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(70, cy, 13, 0, TAU);
        ctx.fill();
        this.label(ctx, String(i + 1), 70, cy + 1, 16, 900, '#3a1d00', 'center');
        lines.forEach((line, li) => this.label(ctx, line, 96, ry + 13 + li * 27, 19.5, 500, '#ded6f5'));
        ry += lines.length * 27 + 12;
      });
      ctx.restore();
    }

    // ---- the 20-stage road
    {
      const e = enter(3);
      const ry = pos.road;
      ctx.save();
      ctx.globalAlpha = e.a;
      ctx.translate(0, e.dy);
      const n = s.totalStars > 0 || this.sprites ? 20 : 20;
      const gapT = 4;
      const totalW = 648;
      const tickW = (totalW - (n - 1) * gapT) / n;
      for (let i = 0; i < n; i++) {
        const st = s.stars[i] ?? 0;
        const now = i + 1 === s.continueStage;
        const x = 36 + i * (tickW + gapT);
        const h = now ? 14 : 7;
        const yTop = ry + 14 - h / 2;
        ctx.save();
        if (now) {
          ctx.shadowColor = 'rgba(150,235,255,0.95)';
          ctx.shadowBlur = 12;
          ctx.fillStyle = '#9bf0ff';
        } else if (st > 0) {
          const gg = ctx.createLinearGradient(0, yTop, 0, yTop + h);
          if (st >= 3) {
            gg.addColorStop(0, '#fff8da');
            gg.addColorStop(1, '#ffc94a');
            ctx.shadowColor = 'rgba(255,200,90,0.8)';
            ctx.shadowBlur = 8;
          } else {
            gg.addColorStop(0, '#ffe6a4');
            gg.addColorStop(1, '#eaa93a');
          }
          ctx.fillStyle = gg;
        } else {
          ctx.fillStyle = 'rgba(255,255,255,0.14)';
        }
        roundRect(ctx, x, yTop, tickW, h, h / 2);
        ctx.fill();
        ctx.restore();
      }
      this.iconStar(ctx, 36 + totalW - 4, ry + 2, 9, '#ffd479');
      this.spaced(ctx, t(s.lang, 'roadCaption'), 360, ry + 46, 15, 700, 'rgba(182,174,210,0.85)', 1.6);
      ctx.restore();
    }

    // ---- best / stars / stamps
    {
      const e = enter(4);
      const sy = pos.stats;
      ctx.save();
      ctx.globalAlpha = e.a;
      ctx.translate(0, e.dy);
      const groups: Array<[string, string, string]> = [
        [t(s.lang, 'best'), this.num(s.best), C.gold1],
        [t(s.lang, 'starsTotal'), this.num(s.totalStars), '#ffcf5c'],
        [t(s.lang, 'stamps'), this.num(s.stamps), C.gold1],
      ];
      const centers = [180, 360, 540];
      groups.forEach(([lab, val, col], i) => {
        this.spaced(ctx, lab, centers[i], sy + 9, 14, 800, C.muted, 1.4);
        this.label(ctx, val, centers[i], sy + 33, 24, 800, col, 'center');
      });
      ctx.restore();
    }

    // ---- character collection peek (the unlock ladder at a glance)
    {
      const e = enter(5);
      const cy0 = pos.collect;
      ctx.save();
      ctx.globalAlpha = e.a;
      ctx.translate(0, e.dy);
      this.spaced(ctx, t(s.lang, 'collectionLabel'), 360, cy0 + 8, 14, 800, C.muted, 1.6);
      const n = UNLOCKS.length;
      const step = 60;
      const x0 = 360 - ((n - 1) * step) / 2;
      const cyc = cy0 + 46;
      for (let i = 0; i < n; i++) {
        const u = UNLOCKS[i];
        const on = s.unlocked.includes(u.char);
        const cx = x0 + i * step;
        ctx.save();
        if (on) {
          ctx.shadowColor = 'rgba(255,200,90,0.55)';
          ctx.shadowBlur = 10;
        }
        ctx.beginPath();
        ctx.arc(cx, cyc, 24, 0, TAU);
        ctx.fillStyle = on ? 'rgba(60,42,110,0.9)' : 'rgba(255,255,255,0.06)';
        ctx.fill();
        ctx.restore();
        ctx.save();
        if (on) {
          ctx.beginPath();
          ctx.arc(cx, cyc, 23, 0, TAU);
          ctx.clip();
          this.char(ctx, u.char, cx, cyc, 50);
        } else {
          // locked: dim silhouette + stage number
          ctx.globalAlpha *= 0.55;
          ctx.beginPath();
          ctx.arc(cx, cyc, 22, 0, TAU);
          ctx.clip();
          this.char(ctx, u.char, cx, cyc, 46, 0.22);
          ctx.restore();
          ctx.save();
          ctx.globalAlpha *= e.a * 0.8;
          this.label(ctx, String(u.stage), cx, cyc + 1, 17, 900, 'rgba(214,202,245,0.85)', 'center');
        }
        ctx.restore();
        if (on) {
          ctx.save();
          ctx.lineWidth = 2.4;
          ctx.strokeStyle = 'rgba(255,214,120,0.85)';
          ctx.beginPath();
          ctx.arc(cx, cyc, 23, 0, TAU);
          ctx.stroke();
          ctx.restore();
        }
      }
      ctx.restore();
    }

    // ---- wallet: coins + the two shop buttons
    {
      const e = enter(6);
      const wy = pos.wallet;
      ctx.save();
      ctx.globalAlpha = e.a;
      ctx.translate(0, e.dy);
      const coinR: Rect = { x: 132, y: wy + 4, w: 116, h: 48 };
      this.chip(ctx, coinR, 24, 'rgba(255,214,120,0.12)', 'rgba(255,214,120,0.34)');
      this.iconCoin(ctx, coinR.x + 24, wy + 28, 13);
      this.label(ctx, this.num(s.coins), coinR.x + 44, wy + 29, 23, 800, C.gold1);

      const bw = 172;
      const bh = 48;
      for (const [i, kind] of ['bomb', 'rainbow'].entries()) {
        const bx = 256 + i * (bw + 10);
        const id = kind === 'bomb' ? 'buyBomb' : 'buyRainbow';
        const price = kind === 'bomb' ? BOMB_PRICE : RAINBOW_PRICE;
        const count = kind === 'bomb' ? s.bomb : s.rainbow;
        const can = s.coins >= price;
        const r: Rect = { x: bx, y: wy + 4, w: bw, h: bh };
        this.hits.push({ id, kind: 'rect', x: r.x, y: r.y, w: r.w, h: r.h, r: 0 });
        const sp = this.spring(id);
        ctx.save();
        ctx.translate(bx + bw / 2, wy + 28);
        ctx.scale(sp.value, sp.value);
        ctx.translate(-(bx + bw / 2), -(wy + 28));
        ctx.globalAlpha *= can ? 1 : 0.5;
        this.chip(ctx, r, 24, 'rgba(255,255,255,0.07)', 'rgba(255,226,180,0.28)');
        this.char(ctx, kind === 'bomb' ? 'momoGolfer' : 'royal', bx + 26, wy + 28, 38);
        this.label(ctx, String(count), bx + 50, wy + 29, 21, 800, C.gold1);
        this.iconCoin(ctx, bx + 104, wy + 28, 9);
        this.label(ctx, String(price), bx + 118, wy + 29, 17, 800, '#ffcf5c');
        ctx.restore();
      }
      ctx.restore();
    }

    // ---- shop hint
    {
      const e = enter(7);
      ctx.save();
      ctx.globalAlpha = e.a;
      ctx.translate(0, e.dy);
      this.label(ctx, t(s.lang, 'shopHint'), 360, pos.hint + 12, 16, 500, 'rgba(182,174,210,0.85)', 'center');
      ctx.restore();
    }

    // ---- PLAY
    {
      const e = enter(8, true);
      ctx.save();
      ctx.globalAlpha = e.a;
      ctx.translate(360, pos.play + playH / 2);
      ctx.scale(e.sc, e.sc);
      ctx.translate(-360, -(pos.play + playH / 2));
      const pr: Rect = { x: 100, y: pos.play, w: 520, h: playH };
      this.button(ctx, 'play', pr, {
        style: 'primary',
        label: t(s.lang, 'play'),
        size: 32,
        radius: 28,
        icon: (c, x, y, rr) => tri(c, x + 2, y, rr * 1.05, Math.PI / 2),
      });
      ctx.restore();
    }

    // ---- CONTINUE
    if (hasCont) {
      const e = enter(9);
      ctx.save();
      ctx.globalAlpha = e.a;
      ctx.translate(0, e.dy);
      const cr: Rect = { x: 100, y: pos.continue, w: 520, h: contH };
      this.button(ctx, 'continue', cr, {
        style: 'ghost',
        label: `${t(s.lang, 'continueAt')} · ${t(s.lang, 'stage')} ${s.continueStage} / ${s.totalStages}`,
        size: 24,
        radius: 24,
      });
      ctx.restore();
    }

    // ---- about
    {
      const e = enter(hasCont ? 10 : 9);
      ctx.save();
      ctx.globalAlpha = e.a;
      this.label(ctx, t(s.lang, 'about'), 360, pos.about + 12, 15, 500, 'rgba(182,174,210,0.75)', 'center');
      ctx.restore();
    }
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
    this.label(ctx, t(s.lang, 'paused'), 360, y + 58, 40, 800, C.gold1, 'center', 1, 'rgba(30,14,0,0.55)');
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
    this.label(ctx, t(s.lang, 'gameOver'), 360, y + 58, 40, 800, '#ffb3b8', 'center', 1, 'rgba(30,8,12,0.55)');
    if (o?.record) {
      const pk = easeOutBack(clamp01((this.enterT - 0.12) / 0.34));
      ctx.save();
      ctx.translate(360, y + 112);
      ctx.scale(pk, pk);
      const g = ctx.createLinearGradient(0, -20, 0, 20);
      g.addColorStop(0, '#ffe9a8');
      g.addColorStop(1, '#f4bd57');
      roundRect(ctx, -90, -20, 180, 40, 20);
      ctx.fillStyle = g;
      ctx.fill();
      this.label(ctx, t(s.lang, 'newRecord'), 0, 1, 20, 900, '#2a1400', 'center');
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
      roundRect(ctx, bx, y + 152, bw, 82, 18);
      ctx.fillStyle = 'rgba(255,255,255,0.055)';
      ctx.fill();
      ctx.restore();
      this.label(ctx, lab, bx + bw / 2, y + 174, 15, 700, C.muted, 'center');
      this.label(ctx, val, bx + bw / 2, y + 206, 26, 800, C.gold1, 'center');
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
      g.addColorStop(0, 'rgba(122,255,206,0.17)');
      g.addColorStop(1, 'rgba(70,190,150,0.08)');
      roundRect(ctx, rx, cy, rw, reasonH, 18);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = 'rgba(150,255,205,0.36)';
      ctx.stroke();
      this.label(ctx, t(s.lang, 'reasonDone'), rx + 16, cy + 28, 15, 800, 'rgba(180,255,220,0.8)');
      this.label(ctx, reasonFits, rx + rw - 16, cy + 29, 20, 700, '#eafff6', 'right');
      this.label(ctx, t(s.lang, 'shotBonusLabel'), rx + 16, cy + 66, 15, 800, 'rgba(180,255,220,0.8)');
      this.label(ctx, c.shotBonus, rx + rw - 16, cy + 67, 21, 800, C.gold1, 'right');
      ctx.restore();
      cy += reasonH + 14;
    }

    // ---- title
    this.label(
      ctx,
      c.title,
      360,
      cy + 26,
      40,
      900,
      c.grand ? '#ffe9b0' : '#b6ffd8',
      'center',
      st(1),
      c.grand ? 'rgba(70,36,0,0.6)' : 'rgba(6,30,20,0.6)',
    );
    cy += 50 + 10;

    // ---- grand badge
    if (c.grand) {
      const gk = easeOutBack(clamp01((this.enterT - 0.2) / 0.36));
      ctx.save();
      ctx.translate(360, cy + 21);
      ctx.scale(gk, gk);
      ctx.globalAlpha *= clamp01((this.enterT - 0.16) / 0.2);
      const g = ctx.createLinearGradient(0, -21, 0, 21);
      g.addColorStop(0, '#fff3c4');
      g.addColorStop(0.6, '#ffc94a');
      g.addColorStop(1, '#eaa93a');
      roundRect(ctx, -150, -21, 300, 42, 21);
      ctx.fillStyle = g;
      ctx.fill();
      this.label(ctx, t(s.lang, 'grandClear'), 0, 1, 22, 900, '#3a1d00', 'center');
      ctx.restore();
      cy += 42 + 10;
    }

    // ---- stage line
    this.label(ctx, c.stageLine, 360, cy + 12, 18, 700, 'rgba(206,196,236,0.85)', 'center', st(2));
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
      g.addColorStop(0, 'rgba(255,214,120,0.26)');
      g.addColorStop(1, 'rgba(255,170,90,0.10)');
      roundRect(ctx, ux, cy, uw, uh, 22);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = `rgba(255,214,120,${0.5 + 0.4 * pulse})`;
      ctx.stroke();
      // portrait with a gold halo
      ctx.save();
      ctx.shadowColor = 'rgba(255,200,90,0.9)';
      ctx.shadowBlur = 18 * pulse;
      ctx.beginPath();
      ctx.arc(ux + 56, cy + uh / 2, 36, 0, TAU);
      ctx.fillStyle = 'rgba(40,24,70,0.9)';
      ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.arc(ux + 56, cy + uh / 2, 35, 0, TAU);
      ctx.clip();
      this.char(ctx, c.unlockedChar.char, ux + 56, cy + uh / 2, 76);
      ctx.restore();
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255,233,176,0.95)';
      ctx.beginPath();
      ctx.arc(ux + 56, cy + uh / 2, 36, 0, TAU);
      ctx.stroke();
      this.spaced(ctx, t(s.lang, 'newUnlock'), ux + 110, cy + 30, 15, 800, '#ffe9b0', 1.4, 1, true);
      this.label(ctx, this.fit(ctx, c.unlockedChar.name, uw - 130, 30, 900), ux + 110, cy + 64, 30, 900, '#fff3c4', 'left', 1, 'rgba(70,36,0,0.6)');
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
      this.chip(ctx, { x: px, y: cy, w: pw, h: ph }, 30, 'rgba(16,10,36,0.78)', 'rgba(255,214,120,0.4)');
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
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = 'rgba(255,214,120,0.9)';
      ctx.beginPath();
      ctx.arc(px + 34, cy + ph / 2, 24, 0, TAU);
      ctx.stroke();
      ctx.restore();
      this.label(ctx, t(s.lang, 'nextUnlockLabel'), px + 68, cy + 19, 14, 800, 'rgba(255,233,176,0.8)');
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
        ctx.fillStyle = 'rgba(255,255,255,0.11)';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(255,255,255,0.10)';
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
          ctx.strokeStyle = '#ffd479';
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
        this.iconStar(ctx, 0, 0, 40, c.grand ? '#ffe9b0' : '#ffd479', true);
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
        ctx.fillStyle = 'rgba(255,255,255,0.055)';
        ctx.fill();
        this.label(ctx, lab, bx + bw / 2, cy + 22, 14, 700, C.muted, 'center');
        this.label(ctx, val, bx + bw / 2, cy + 54, this.fit(ctx, val, bw - 16, 24, 800) === val ? 24 : 19, 800, C.gold1, 'center');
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
      ctx.fillStyle = 'rgba(255,210,120,0.12)';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = 'rgba(255,214,120,0.3)';
      ctx.stroke();
      this.label(ctx, t(s.lang, 'rewardLabel'), 360, cy + 20, 15, 800, 'rgba(255,214,120,0.9)', 'center');
      rewardLines.forEach((line, i) => this.label(ctx, line, 360, cy + 46 + i * 26, 19, 700, '#ffe9b0', 'center'));
      ctx.restore();
      cy += rewardH + 10;
    }

    // ---- gauge text
    if (c.gauge) {
      this.label(ctx, c.gauge, 360, cy + 13, 16, 700, '#cfe9ff', 'center', st(6));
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
    ctx.fillStyle = 'rgba(6,3,14,0.97)';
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
