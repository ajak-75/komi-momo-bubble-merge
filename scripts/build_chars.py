#!/usr/bin/env python3
"""Cut crisp circular character-bubble sprites from the 2026-12-19 KOMI & MOMO sheets.

Sources (user attachments, 2026-12-19):
  attachments/2026-12-19/1000021690-*.jpg  3x3 character close-ups (royal couple, king momo,
                                           golfer momo, flower-crown komi, princess komi, idol komi ...)
  attachments/2026-12-19/1000021680-*.jpg  high-res golden crown King Komi
  attachments/2026-12-19/1000021684-*.jpg  3x3 bubbles with crisp coloured glass rims
  attachments/2026-12-19/1000021692-*.jpg  5 Dancheong flower bubbles

Outputs:
  public/assets/bubbles/{violet,red,mint,pink,sky,gold}.webp  — the six play colours
  public/assets/chars/*.webp                                  — mascots, specials, treasure

Every sprite is cut with an anti-aliased circular alpha mask (the source art sits
on a white studio backdrop), resized to 320 px and saved as WebP with alpha.
"""

from __future__ import annotations

import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
ATT = Path("/workspace/attachments/2026-12-19")
BUBBLES = ROOT / "public" / "assets" / "bubbles"
CHARS = ROOT / "public" / "assets" / "chars"
SIZE = 320


def load(path_glob: str) -> Image.Image:
    matches = sorted(ATT.glob(path_glob))
    if not matches:
        raise FileNotFoundError(path_glob)
    return Image.open(matches[0]).convert("RGB")


def cell_box(img: Image.Image, cols: int, rows: int, cx: int, cy: int, pad: float = 0.0) -> Image.Image:
    """Crop one cell of an evenly spaced grid."""
    w, h = img.size
    cw, ch = w / cols, h / rows
    box = (
        int(round(cx * cw - pad)),
        int(round(cy * ch - pad)),
        int(round((cx + 1) * cw + pad)),
        int(round((cy + 1) * ch + pad)),
    )
    return img.crop(box)


def find_bubble(img: Image.Image) -> tuple[float, float, float]:
    """Centre and radius of the non-white bubble inside a (cell) crop."""
    arr = np.asarray(img).astype(np.float32)
    lum = arr.max(axis=2)
    sat = arr.max(axis=2) - arr.min(axis=2)
    mask = (lum < 238) | (sat > 26)
    ys, xs = np.nonzero(mask)
    if len(xs) == 0:
        raise ValueError("no bubble found")
    x0, x1 = np.percentile(xs, 0.5), np.percentile(xs, 99.5)
    y0, y1 = np.percentile(ys, 0.5), np.percentile(ys, 99.5)
    cx, cy = (x0 + x1) / 2.0, (y0 + y1) / 2.0
    r = min(x1 - x0, y1 - y0) / 2.0
    return cx, cy, r


def circular_sprite(
    src: Image.Image,
    out_size: int = SIZE,
    shrink: float = 0.965,
    rim: tuple[int, int, int] | None = None,
    rim_width: float = 0.0,
    rim_strength: float = 0.0,
    glow: tuple[int, int, int] | None = None,
    zoom: float = 1.08,
) -> Image.Image:
    """Cut the bubble with a circular mask.

    `zoom` is how far beyond the detected bubble edge the crop reaches (so the
    glass fills the square like the old sprites), `shrink` is where the circular
    mask falls relative to the detected edge (keeps a hair of white backdrop out).
    """
    cx, cy, r = find_bubble(src)
    half = r * zoom
    box = (cx - half, cy - half, cx + half, cy + half)
    crop = src.crop((int(round(box[0])), int(round(box[1])), int(round(box[2])), int(round(box[3]))))
    crop = crop.resize((out_size, out_size), Image.LANCZOS)

    # Anti-aliased circular mask (supersampled 4x, then downsampled).
    ss = 4
    mask = Image.new("L", (out_size * ss, out_size * ss), 0)
    d = ImageDraw.Draw(mask)
    fx = shrink / zoom  # mask radius as a fraction of the output half-size
    inset = int(round(out_size * ss * (0.5 - 0.5 * fx)))
    d.ellipse((inset, inset, out_size * ss - inset, out_size * ss - inset), fill=255)
    mask = mask.resize((out_size, out_size), Image.LANCZOS)
    # A slight feather on the last few pixels so the glass edge melts into the board.
    mask = mask.filter(ImageFilter.GaussianBlur(radius=max(0.6, out_size * 0.004)))

    rgba = crop.convert("RGBA")
    rgba.putalpha(mask)

    if rim is not None and rim_width > 0:
        ring = Image.new("RGBA", (out_size * ss, out_size * ss), (0, 0, 0, 0))
        rd = ImageDraw.Draw(ring)
        w = out_size * ss * rim_width
        inset2 = int(round(out_size * ss * (0.5 - 0.5 * fx) + out_size * ss * 0.02))
        alpha = int(255 * rim_strength)
        rd.ellipse(
            (inset2, inset2, out_size * ss - inset2, out_size * ss - inset2),
            outline=(rim[0], rim[1], rim[2], alpha),
            width=int(round(w)),
        )
        if glow is not None:
            rd.ellipse(
                (inset2, inset2, out_size * ss - inset2, out_size * ss - inset2),
                outline=(glow[0], glow[1], glow[2], int(alpha * 0.55)),
                width=int(round(w * 1.8)),
            )
        ring = ring.resize((out_size, out_size), Image.LANCZOS)
        ring = ring.filter(ImageFilter.GaussianBlur(radius=out_size * 0.006))
        ring.putalpha(Image.composite(ring.getchannel("A"), Image.new("L", ring.size, 0), mask))
        rgba = Image.alpha_composite(rgba, ring)

    return rgba


def save(img: Image.Image, path: Path, quality: int = 88) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, "WEBP", quality=quality, method=6)
    print(f"{path.relative_to(ROOT)}  {path.stat().st_size // 1024}KB")


def main() -> None:
    grid_chars = load("1000021690-*.jpg")   # 3x3 character close-ups
    king_komi = load("1000021680-*.jpg")    # ultra high-res golden crown King Komi
    grid_rims = load("1000021684-*.jpg")    # 3x3 crisp coloured-rim bubbles
    flowers = load("1000021692-*.jpg")      # 5 Dancheong flower bubbles

    # ------------------------------------------------------------------ chars
    # 1000021690 grid: row-major (col, row)
    char_cells = {
        "momo_hoodie": (0, 0),
        "komi_ribbon": (1, 0),
        "momo_beret": (2, 0),
        "komi_idol": (0, 1),
        "royal": (1, 1),
        "king_momo": (2, 1),
        "komi_flower": (0, 2),
        "momo_golfer": (1, 2),
        "komi_princess": (2, 2),
    }
    for name, (cx, cy) in char_cells.items():
        cell = cell_box(grid_chars, 3, 3, cx, cy)
        save(circular_sprite(cell, shrink=0.955), CHARS / f"{name}.webp")

    save(circular_sprite(king_komi, shrink=0.955), CHARS / "king_komi.webp")

    # ------------------------------------------------------- six play bubbles
    # Coloured glass rims come straight from the 1000021684 sheet; the red
    # flower comes from the Dancheong sheet and gets a crisp red rim so it can
    # never be mistaken for pink at 40 px.
    def cell(img: Image.Image, cols: int, rows: int, cx: int, cy: int, **kw) -> Image.Image:
        return circular_sprite(cell_box(img, cols, rows, cx, cy), **kw)

    save(cell(grid_rims, 3, 3, 0, 0, shrink=0.965), BUBBLES / "violet.webp")            # purple paw
    save(
        cell(
            flowers, 3, 2, 0, 0,
            shrink=0.955,
            rim=(255, 64, 72),
            rim_width=0.055,
            rim_strength=0.85,
            glow=(255, 150, 90),
        ),
        BUBBLES / "red.webp",
    )                                                                                   # red dancheong flower
    save(cell(grid_rims, 3, 3, 0, 1, shrink=0.965), BUBBLES / "mint.webp")              # green rim beret momo
    save(cell(grid_rims, 3, 3, 1, 1, shrink=0.965), BUBBLES / "pink.webp")              # magenta rim komi ribbon
    save(cell(grid_rims, 3, 3, 0, 2, shrink=0.965), BUBBLES / "sky.webp")               # cyan rim hanbok komi
    save(cell(grid_rims, 3, 3, 2, 2, shrink=0.965), BUBBLES / "gold.webp")              # gold rim crowned komi


if __name__ == "__main__":
    main()
