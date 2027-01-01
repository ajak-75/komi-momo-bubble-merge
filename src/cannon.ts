/**
 * The gameplay launch dock — shared by the play field (src/render.ts) and the
 * title screen (src/ui.ts), so the cannon on the menu is the exact same piece
 * of hardware the player fires: midnight-velvet plinth with a champagne-gold
 * rim, engraved brushed-gold elliptical dock plate, compass arcs with diamond
 * pips, tilted velvet barrel with gold rails, brushed-gold muzzle collar and
 * the brass recoil plate at the root.
 *
 * Geometry is authored in world units at scale 1 exactly as the game has always
 * drawn it (turret pivot 24 units above the plinth top, barrel radius 21, …).
 * A `scale` simply shrinks or grows the whole dock around its turret pivot, so
 * the menu preview can show it at a boutique size without redrawing a thing.
 */

/** Bubble radius in world units (matches core/hex BUBBLE_RADIUS). */
const R = 45;

export interface DockOpts {
  /** Turret pivot x (the loaded bubble's centre). */
  x: number;
  /** Turret pivot y (the loaded bubble's centre). */
  y: number;
  /** Barrel angle: 0 points straight up, positive leans right. */
  angle: number;
  /** Overall scale around the turret pivot (default 1 = gameplay size). */
  scale?: number;
  /** Recoil kick along the barrel axis, in local units (gameplay only). */
  recoil?: number;
  /** Soft champagne pool behind the loaded bubble (default true). */
  pool?: boolean;
}

/**
 * Draws the dock and the bare barrel (no bubbles, no charge gauge, no muzzle
 * flash). The caller paints the loaded bubble on top at (x, y).
 */
export function drawLaunchDock(ctx: CanvasRenderingContext2D, o: DockOpts): void {
  const x = o.x;
  const y = o.y;
  const s = o.scale && o.scale > 0 ? o.scale : 1;
  // The plinth top always sits 24 local units under the turret pivot.
  const baseY = y + 24 * s;
  const py = (y - baseY) / s; // turret pivot in dock-local units (= -24)
  const kick = o.recoil ?? 0;

  ctx.save();
  ctx.translate(x, baseY);
  ctx.scale(s, s);

  /* ---- soft grounded shadow ---- */
  ctx.save();
  const shadow = ctx.createRadialGradient(0, 58, 8, 0, 58, 170);
  shadow.addColorStop(0, 'rgba(0, 0, 0, 0.6)');
  shadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = shadow;
  ctx.beginPath();
  ctx.ellipse(0, 58, 170, 24, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  /* ---- midnight-velvet plinth with a champagne-gold rim ---- */
  const pw = 236;
  const ph = 70;
  const plinth = ctx.createLinearGradient(0, 0, 0, ph);
  plinth.addColorStop(0, '#30205E');
  plinth.addColorStop(0.45, '#1C123C');
  plinth.addColorStop(1, '#0F0922');
  roundRect(ctx, -pw / 2, 0, pw, ph, 30);
  ctx.fillStyle = plinth;
  ctx.fill();
  const rim = ctx.createLinearGradient(0, 0, 0, ph);
  rim.addColorStop(0, 'rgba(251, 240, 210, 0.72)');
  rim.addColorStop(0.5, 'rgba(230, 197, 126, 0.46)');
  rim.addColorStop(1, 'rgba(138, 101, 38, 0.42)');
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = rim;
  roundRect(ctx, -pw / 2 + 0.75, 0.75, pw - 1.5, ph - 1.5, 29);
  ctx.stroke();
  // engraved inner inlay
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(251, 240, 210, 0.10)';
  roundRect(ctx, -pw / 2 + 6, 6, pw - 12, ph - 12, 24);
  ctx.stroke();

  /* ---- brushed-gold dock plate (elliptical brass band) ---- */
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0, 13, pw / 2 - 22, 15, 0, 0, Math.PI * 2);
  const brass = ctx.createLinearGradient(-96, 0, 96, 0);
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
  ctx.ellipse(0, 13, pw / 2 - 46, 8, 0, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(31, 17, 51, 0.42)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0, 12, pw / 2 - 56, 5, 0, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(251, 240, 210, 0.4)';
  ctx.lineWidth = 0.9;
  ctx.stroke();
  ctx.restore();

  /* ---- engraved compass arcs around the muzzle + diamond pips ---- */
  ctx.save();
  ctx.strokeStyle = 'rgba(230, 197, 126, 0.34)';
  ctx.lineWidth = 1.3;
  for (const [a0, a1] of [
    [-2.62, -0.52],
    [0.52, 2.62],
  ] as const) {
    ctx.beginPath();
    ctx.arc(0, py, R + 29, a0, a1);
    ctx.stroke();
  }
  for (const a of [-2.62, -0.52, 0.52, 2.62]) {
    ctx.save();
    ctx.translate(Math.cos(a) * (R + 29), py + Math.sin(a) * (R + 29));
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = 'rgba(230, 197, 126, 0.55)';
    ctx.fillRect(-2.4, -2.4, 4.8, 4.8);
    ctx.restore();
  }
  ctx.restore();

  /* ---- soft champagne glow pooled where the loaded bubble rests ---- */
  if (o.pool !== false) {
    const pool = ctx.createRadialGradient(0, py + 8, 6, 0, py + 8, R + 34);
    pool.addColorStop(0, 'rgba(243, 213, 142, 0.16)');
    pool.addColorStop(0.55, 'rgba(230, 197, 126, 0.06)');
    pool.addColorStop(1, 'rgba(230, 197, 126, 0)');
    ctx.fillStyle = pool;
    ctx.beginPath();
    ctx.arc(0, py + 8, R + 34, 0, Math.PI * 2);
    ctx.fill();
  }

  /* ---- tilted velvet barrel: gold rails · muzzle collar · brass recoil plate ---- */
  ctx.save();
  ctx.translate(0, py);
  ctx.rotate(o.angle);
  ctx.translate(0, kick);
  const bLen = R + 44;
  const barrel = ctx.createLinearGradient(-23, 0, 23, 0);
  barrel.addColorStop(0, '#3C2A6C');
  barrel.addColorStop(0.35, '#251848');
  barrel.addColorStop(0.7, '#181036');
  barrel.addColorStop(1, '#0E0822');
  roundRect(ctx, -21, -bLen, 42, bLen, 17);
  ctx.fillStyle = barrel;
  ctx.fill();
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

  ctx.restore();
}

/** Distance from the turret pivot to the very tip of the muzzle at scale `s`. */
export function muzzleTip(o: { x: number; y: number; angle: number; scale?: number }): { x: number; y: number } {
  const s = o.scale && o.scale > 0 ? o.scale : 1;
  const len = (R + 44 + 4) * s;
  return { x: o.x + Math.sin(o.angle) * len, y: o.y - Math.cos(o.angle) * len };
}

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
