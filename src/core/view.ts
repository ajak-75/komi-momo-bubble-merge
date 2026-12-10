/**
 * How the fixed-width board world is fitted onto whatever field the device
 * gives us.
 *
 * The world is always 720 units wide, so the first fit is "width decides the
 * scale". That is right for a phone held upright, but a short, wide window (a
 * laptop browser, a split screen) would then leave the world so short that the
 * ten-row boards would start on the danger line. So the world also has a floor:
 * if fitting the width would make it shorter than MIN_VIEW_HEIGHT, the scale
 * comes from the height instead and the extra width is split into two even
 * side margins — the board shrinks a little rather than the stage opening on
 * top of the line.
 */

import { BOARD_WIDTH } from './hex';
import { MIN_VIEW_HEIGHT } from './config';

export interface ViewFit {
  /** Device pixels per world unit. */
  scale: number;
  /** Left edge of the world inside the canvas, in device pixels. */
  offsetX: number;
  /** World height the canvas now shows (always >= MIN_VIEW_HEIGHT). */
  worldH: number;
}

export function fitView(cssW: number, cssH: number, dpr: number): ViewFit {
  const deviceW = Math.max(1, cssW) * dpr;
  const deviceH = Math.max(1, cssH) * dpr;
  const byWidth = deviceW / BOARD_WIDTH;
  const byHeight = deviceH / MIN_VIEW_HEIGHT;
  const scale = Math.max(0.0001, Math.min(byWidth, byHeight));
  return {
    scale,
    offsetX: Math.max(0, (deviceW - BOARD_WIDTH * scale) / 2),
    worldH: deviceH / scale,
  };
}
