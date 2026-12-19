/**
 * Classic special-bubble art — the clean drawn Bomb orb and the glossy
 * prismatic Rainbow orb (restored after player feedback: the characters on
 * the bomb/rainbow buttons read as visual noise during play).
 *
 * Shared by the renderer (bubble on the board / cannon / in flight) and the
 * canvas UI (Bomb · Rainbow tool buttons and the shop chips), restyled in the
 * Midnight Purple + Champagne Gold palette.
 */

import { COLORS } from './core/config';

/** Dark-iron bomb sphere with a glowing champagne-gold spark fuse. */
export function drawBombOrb(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  time: number,
  alpha = 1,
): void {
  ctx.save();
  ctx.globalAlpha *= alpha;

  // soft warm halo so the dark shell still pops on the midnight field
  const halo = ctx.createRadialGradient(x, y, r * 0.55, x, y, r * 1.25);
  halo.addColorStop(0, 'rgba(243, 213, 142, 0)');
  halo.addColorStop(0.72, 'rgba(243, 213, 142, 0.18)');
  halo.addColorStop(1, 'rgba(243, 213, 142, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(x, y, r * 1.25, 0, Math.PI * 2);
  ctx.fill();

  // dark-iron shell
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.12, x, y, r);
  g.addColorStop(0, '#7A7394');
  g.addColorStop(0.42, '#3A3252');
  g.addColorStop(0.82, '#1E1734');
  g.addColorStop(1, '#0E0A1C');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.95, 0, Math.PI * 2);
  ctx.fill();

  // inner heat so the dark shell reads as "explosive" at 45px
  const spark = 0.55 + 0.45 * Math.abs(Math.sin(time * 12));
  const heat = ctx.createRadialGradient(x, y + r * 0.05, r * 0.05, x, y, r * 0.85);
  heat.addColorStop(0, `rgba(243, 196, 108, ${0.30 * spark})`);
  heat.addColorStop(1, 'rgba(243, 196, 108, 0)');
  ctx.fillStyle = heat;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.9, 0, Math.PI * 2);
  ctx.fill();

  // champagne-gold rim
  ctx.strokeStyle = 'rgba(230, 197, 126, 0.92)';
  ctx.lineWidth = Math.max(2, r * 0.075);
  ctx.beginPath();
  ctx.arc(x, y, r * 0.95, 0, Math.PI * 2);
  ctx.stroke();

  // fuse and its glowing spark
  ctx.save();
  ctx.shadowColor = 'rgba(243, 213, 142, 0.8)';
  ctx.shadowBlur = Math.max(4, r * 0.22);
  ctx.strokeStyle = 'rgba(251, 240, 210, 0.95)';
  ctx.lineWidth = Math.max(2, r * 0.085);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x + r * 0.34, y - r * 0.76);
  ctx.quadraticCurveTo(x + r * 0.86, y - r * 1.02, x + r * 0.56, y - r * 1.4);
  ctx.stroke();
  ctx.restore();

  // spark: a tiny four-point star with a glowing core
  const sx = x + r * 0.56;
  const sy = y - r * 1.42;
  const sr = r * 0.3 * (0.85 + 0.15 * spark);
  ctx.save();
  ctx.shadowColor = 'rgba(243, 213, 142, 0.95)';
  ctx.shadowBlur = Math.max(4, r * 0.26);
  ctx.fillStyle = `rgba(251, 240, 210, ${0.9 * spark + 0.08})`;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const rad = i % 2 === 0 ? sr : sr * 0.36;
    const a = (Math.PI * i) / 4 - Math.PI / 2;
    const px = sx + Math.cos(a) * rad;
    const py = sy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(sx, sy, sr * 0.24, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // specular glint on the shell
  ctx.fillStyle = 'rgba(251, 246, 236, 0.34)';
  ctx.beginPath();
  ctx.ellipse(x - r * 0.32, y - r * 0.38, r * 0.3, r * 0.18, -0.6, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/** Glossy prismatic rainbow orb — six spinning colour petals under a glass gloss. */
export function drawRainbowOrb(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  time: number,
  alpha = 1,
): void {
  ctx.save();
  ctx.globalAlpha *= alpha;

  // soft pearl halo
  const halo = ctx.createRadialGradient(x, y, r * 0.6, x, y, r * 1.2);
  halo.addColorStop(0, 'rgba(251, 240, 210, 0)');
  halo.addColorStop(0.75, 'rgba(251, 240, 210, 0.20)');
  halo.addColorStop(1, 'rgba(251, 240, 210, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(x, y, r * 1.2, 0, Math.PI * 2);
  ctx.fill();

  const tints = [COLORS.violet.tint, COLORS.red.tint, COLORS.gold.tint, COLORS.mint.tint, COLORS.sky.tint, COLORS.pink.tint];
  const slice = (Math.PI * 2) / tints.length;
  const spin = time * 0.8;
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
  // glass gloss: bright crown, deep velvet foot
  const gloss = ctx.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.1, x, y, r);
  gloss.addColorStop(0, 'rgba(255, 252, 244, 0.78)');
  gloss.addColorStop(0.42, 'rgba(255, 252, 244, 0.08)');
  gloss.addColorStop(1, 'rgba(10, 4, 26, 0.38)');
  ctx.fillStyle = gloss;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.restore();

  // champagne hairline rim + inner ivory glint
  ctx.strokeStyle = 'rgba(251, 240, 210, 0.85)';
  ctx.lineWidth = Math.max(2, r * 0.07);
  ctx.beginPath();
  ctx.arc(x, y, r * 0.94, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(251, 240, 210, 0.28)';
  ctx.lineWidth = Math.max(1, r * 0.03);
  ctx.beginPath();
  ctx.arc(x, y, r * 0.84, -2.5, -1.35);
  ctx.stroke();

  ctx.restore();
}
