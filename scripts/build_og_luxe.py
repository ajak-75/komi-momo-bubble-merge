#!/usr/bin/env python3
"""Build the Midnight Purple + Champagne Gold OG cover (1200x630).

Renders at 2x and downsamples with LANCZOS. Uses only the game's own real
sprites (public/assets/bubbles & public/assets/chars) clipped into double-ring
champagne-gold medallions with soft glow and reflections — no flat white halos,
no chunky comic outline lettering.

Outputs:
  public/assets/og-cover-luxe.jpg
  downloads/bubble-og-luxe-preview.jpg   (visual preview for the user)
"""

from __future__ import annotations

import math
import pathlib
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = pathlib.Path(__file__).resolve().parents[1]
ASSETS = ROOT / "public" / "assets"
OUT_PUBLIC = ASSETS / "og-cover-luxe.jpg"
OUT_PREVIEW = pathlib.Path("/workspace/downloads/bubble-og-luxe-preview.jpg")

W, H = 1200, 630
S = 2
W2, H2 = W * S, H * S

FONT_SERIF = "/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf"
FONT_SANS_MED = "/workspace/.fonts/Roboto-Medium.ttf"
FONT_SANS_REG = "/workspace/.fonts/Roboto-Regular.ttf"
FONT_SANS_LIGHT = "/workspace/.fonts/Roboto-Light.ttf"
FONT_KR = "/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf"

GOLD_SHEEN = (251, 240, 210)
GOLD_LIGHT = (243, 213, 142)
GOLD = (230, 197, 126)
GOLD_MID = (216, 174, 95)
GOLD_DEEP = (196, 155, 85)
GOLD_DARK = (138, 101, 38)
IVORY = (251, 246, 236)
PLUM_INK = (31, 17, 51)


def smooth(t):
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def _fill_gradient(arr, t, stops):
    """arr[..., 3] rgb float array; t same shape 0..1; stops list[(t, (r,g,b))]."""
    ts = [s[0] for s in stops]
    for i in range(3):
        cs = [s[1][i] for s in stops]
        arr[..., i] = np.interp(t, ts, cs)
    return arr


# ---------------------------------------------------------------- background


def build_background() -> np.ndarray:
    yy, xx = np.mgrid[0:H2, 0:W2].astype(np.float32)
    x = xx / S
    y = yy / S

    # deep velvety midnight purple radial: warm indigo-plum aura -> #120B24 -> #080412
    cx, cy, R = 650.0, 255.0, 880.0
    r = np.hypot(x - cx, y - cy)
    t = np.clip(r / R, 0.0, 1.0)
    bg = np.zeros((H2, W2, 3), dtype=np.float32)
    _fill_gradient(
        bg,
        t,
        [
            (0.0, (48, 29, 94)),
            (0.15, (38, 23, 72)),
            (0.34, (36, 22, 69)),  # #241645
            (0.56, (20, 12, 40)),
            (0.78, (14, 8, 28)),  # #120B24 -> #080412 bridge
            (1.0, (8, 4, 18)),  # #080412
        ],
    )

    # warm champagne halo behind the character cluster (right side)
    hx, hy = 870.0, 310.0
    hr = np.hypot(x - hx, y - hy)
    w = np.clip(1.0 - hr / 420.0, 0.0, 1.0) ** 2 * 0.17
    add = w[..., None] * np.array([236, 202, 138], dtype=np.float32)
    bg = 255.0 - (255.0 - bg) * (255.0 - add) / 255.0

    # quiet indigo plum swell lower-left so the text block isn't flat
    lx, ly = 250.0, 520.0
    lr = np.hypot(x - lx, y - ly)
    w2 = np.clip(1.0 - lr / 520.0, 0.0, 1.0) ** 2 * 0.10
    add2 = w2[..., None] * np.array([90, 56, 160], dtype=np.float32)
    bg = 255.0 - (255.0 - bg) * (255.0 - add2) / 255.0

    # delicate drifting champagne-gold bokeh dust motes
    rng = random.Random(20261219)
    motes = np.zeros((H2, W2), dtype=np.float32)
    for _ in range(46):
        mx = rng.uniform(10, W - 10)
        my = rng.uniform(10, H - 10)
        if rng.random() < 0.72:
            rr = rng.uniform(1.8, 6.5)
            a = rng.uniform(0.05, 0.20)
        else:
            rr = rng.uniform(8.0, 24.0)
            a = rng.uniform(0.035, 0.10)
        d2 = ((x - mx) ** 2 + (y - my) ** 2) / (rr * rr)
        motes += a * np.exp(-d2 * 2.1)
    # tiny star specks
    for _ in range(46):
        mx = rng.uniform(8, W - 8)
        my = rng.uniform(8, H - 8)
        rr = rng.uniform(0.7, 1.5)
        a = rng.uniform(0.25, 0.75)
        d2 = ((x - mx) ** 2 + (y - my) ** 2) / (rr * rr)
        motes += a * np.exp(-d2 * 2.6)
    # keep the text block calm: dampen motes on the left text area a touch
    calm = 1.0 - 0.45 * smooth((620.0 - x) / 260.0) * smooth((420.0 - y) / 200.0)
    motes *= calm
    addm = np.clip(motes, 0, 1)[..., None] * np.array(GOLD_LIGHT, dtype=np.float32)
    bg = 255.0 - (255.0 - bg) * (255.0 - addm) / 255.0

    # soft vignette to lock the frame
    vd = np.hypot((x - 600) / 700.0, (y - 315) / 400.0)
    vig = smooth((vd - 0.62) / 0.55) * 0.42
    bg *= (1.0 - vig[..., None])

    return np.clip(bg, 0, 255).astype(np.uint8)


# ------------------------------------------------------------------ sprites


def over_rgba(dst: np.ndarray, src_rgb: np.ndarray, src_a: np.ndarray) -> np.ndarray:
    """dsts (h,w,4 float 0..255), src_rgb (h,w,3 0..255 float), src_a (h,w 0..1)."""
    a = src_a[..., None]
    da = dst[..., 3:4] / 255.0
    oa = a + da * (1.0 - a)
    orgb = (src_rgb * a + dst[..., :3] * da * (1.0 - a)) / np.maximum(oa, 1e-6)
    return np.concatenate([orgb, oa * 255.0], axis=-1)


def make_medallion(path: pathlib.Path, D: float, ring_w: float = 2.8, zoom: float = 1.075, gloss: float = 0.16):
    """A circular sprite medallion with a double champagne-gold ring.

    D is the final (1x) outer diameter including the ring; returns an RGBA PIL
    image at 2x size.
    """
    D2 = int(round(D * S))
    pad = 8 * S
    size = D2 + 2 * pad
    c = (size - 1) / 2.0
    Rf = D2 / 2.0 - ring_w * S  # face radius

    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    dx = xx - c
    dy = yy - c
    dist = np.hypot(dx, dy)

    # --- sprite, enlarged so its own rim falls just outside our face mask
    src = Image.open(path).convert("RGBA")
    content_r = 145.0
    scale = (Rf * zoom) / content_r
    nw = int(round(src.width * scale))
    spr = src.resize((nw, nw), Image.LANCZOS)
    face = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    face.paste(spr, (int(round(c - nw / 2.0)), int(round(c - nw / 2.0))), spr)
    arr = np.array(face).astype(np.float32)

    # circular mask with a clean antialiased edge
    aa = np.clip((Rf + 0.5 - dist) / 1.6, 0.0, 1.0)
    alpha = arr[..., 3] / 255.0 * aa
    rgb = arr[..., :3] / 255.0

    # glass gloss: soft crown highlight (top-left), deep velvet foot
    gx = c - 0.30 * Rf
    gy = c - 0.36 * Rf
    gd = np.hypot(xx - gx, yy - gy) / (1.0 * Rf)
    gl = np.clip(1.0 - gd, 0.0, 1.0) ** 2 * gloss
    rgb = rgb + (1.0 - rgb) * gl[..., None]
    sh = np.clip((dist - (Rf - 14 * S)) / (14 * S), 0.0, 1.0) ** 1.7 * 0.26
    rgb = rgb * (1.0 - sh[..., None]) + (np.array([8, 4, 18], dtype=np.float32) / 255.0) * sh[..., None]

    # hairline ivory inner ring, inlaid just inside the face edge
    rin = np.exp(-(((dist - (Rf - 4.6 * S)) / (0.75 * S)) ** 2))
    rin_a = rin * 0.55 * aa
    rgb = rgb * (1.0 - rin_a[..., None]) + (np.array(GOLD_SHEEN, dtype=np.float32) / 255.0) * rin_a[..., None]

    out = np.concatenate([rgb * 255.0, alpha[..., None] * 255.0], axis=-1)

    # dark velvet gap ring right outside the face
    g0 = Rf - 0.2 * S
    g1 = Rf + 1.0 * S
    band = smooth((dist - g0) / 1.2) * smooth((g1 - dist) / 1.2)
    out = over_rgba(out, np.broadcast_to(np.array([28, 18, 56], dtype=np.float32), (size, size, 3)).copy(), band * 0.95)

    # brushed champagne-gold outer ring with a diagonal satin gradient
    r0 = Rf + 0.9 * S
    r1 = Rf + 0.9 * S + ring_w * S
    ring_a = smooth((dist - r0) / 1.1) * smooth((r1 - dist) / 1.1)
    tg = np.clip((dx + dy) / (2.0 * r1) + 0.5, 0.0, 1.0)
    ring_rgb = np.zeros((size, size, 3), dtype=np.float32)
    _fill_gradient(
        ring_rgb,
        tg,
        [
            (0.0, GOLD_SHEEN),
            (0.26, GOLD_LIGHT),
            (0.55, GOLD),
            (0.8, GOLD_DEEP),
            (1.0, (150, 110, 48)),
        ],
    )
    # extra specular glint on the upper-left arc
    spec = np.clip(1.0 - np.hypot(dx + 0.55 * r1, dy + 0.62 * r1) / (0.75 * r1), 0.0, 1.0) ** 2
    ring_rgb = ring_rgb + (255.0 - ring_rgb) * (spec * 0.45)[..., None]
    out = over_rgba(out, ring_rgb, ring_a)

    # fine dark outer hairline to seat the ring on the velvet
    h0 = r1
    h1 = r1 + 0.7 * S
    hair = smooth((dist - h0) / 0.9) * smooth((h1 - dist) / 0.9)
    out = over_rgba(out, np.broadcast_to(np.array([20, 12, 40], dtype=np.float32), (size, size, 3)).copy(), hair * 0.5)

    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGBA")


def add_glow(base: Image.Image, cx: float, cy: float, R: float, strength: float = 0.26):
    """Warm champagne halo behind a medallion (1x coords, drawn at 2x)."""
    size = int(round(R * 2.5 * 2 * S))
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    c = (size - 1) / 2.0
    d = np.hypot(xx - c, yy - c) / (R * S)
    a = np.clip(1.0 - d / 1.25, 0.0, 1.0) ** 2.2 * strength
    rgba = np.zeros((size, size, 4), dtype=np.float32)
    rgba[..., 0] = 243
    rgba[..., 1] = 213
    rgba[..., 2] = 142
    rgba[..., 3] = a * 255.0
    glow = Image.fromarray(rgba.astype(np.uint8), "RGBA")
    base.alpha_composite(glow, (int(round(cx * S - size / 2)), int(round(cy * S - size / 2))))


def add_floor(base: Image.Image, cx: float, cy: float, R: float):
    """Soft shadow + warm reflection ellipse under a medallion."""
    w = int(round(R * 2.4 * S))
    h = int(round(R * 0.8 * S))
    layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    # shadow
    d.ellipse([w * 0.12, h * 0.22, w * 0.88, h * 0.86], fill=(2, 1, 8, 140))
    layer = layer.filter(ImageFilter.GaussianBlur(radius=3.4 * S))
    base.alpha_composite(layer, (int(round(cx * S - w / 2)), int(round((cy + R * 0.98) * S - h / 2))))
    # champagne reflection
    rw = int(round(R * 1.5 * S))
    rh = int(round(R * 0.30 * S))
    refl = Image.new("RGBA", (rw, rh), (0, 0, 0, 0))
    dr = ImageDraw.Draw(refl)
    dr.ellipse([rw * 0.12, rh * 0.15, rw * 0.88, rh * 0.85], fill=(243, 213, 142, 70))
    refl = refl.filter(ImageFilter.GaussianBlur(radius=4 * S))
    base.alpha_composite(refl, (int(round(cx * S - rw / 2)), int(round((cy + R * 1.0) * S - rh / 2))))


def place_medallion(base: Image.Image, path: pathlib.Path, cx: float, cy: float, D: float, gloss: float = 0.16, glow: float = 0.24):
    R = D / 2.0
    add_floor(base, cx, cy, R)
    add_glow(base, cx, cy, R, glow)
    med = make_medallion(path, D, gloss=gloss)
    base.alpha_composite(med, (int(round(cx * S - med.width / 2.0)), int(round(cy * S - med.height / 2.0))))


# --------------------------------------------------------------------- text


def text_width(text: str, font_path: str, size: float, tracking: float = 0.0) -> float:
    font = ImageFont.truetype(font_path, int(round(size * S)))
    if tracking:
        return sum(font.getlength(ch) for ch in text) / S + tracking * (len(text) - 1)
    return font.getlength(text) / S


def runs_mask(runs, x: float, baseline: float, font_path: str, size: float, tracking: float = 0.0, stroke: int = 0):
    """runs: list of (text, color_rgb or None, gap_after_px). Returns (mask L, total_width)."""
    font = ImageFont.truetype(font_path, int(round(size * S)))
    mask = Image.new("L", (W2, H2), 0)
    d = ImageDraw.Draw(mask)
    px = x * S
    x0 = px
    for text, _col, gap in runs:
        if tracking:
            for ch in text:
                d.text((px, baseline * S), ch, font=font, fill=255, anchor="ls", stroke_width=stroke, stroke_fill=255)
                px += font.getlength(ch) + tracking * S
            px -= tracking * S
        else:
            d.text((px, baseline * S), text, font=font, fill=255, anchor="ls", stroke_width=stroke, stroke_fill=255)
            px += font.getlength(text)
        px += gap * S
    return mask, (px - x0) / S


def paste_mask_gradient(base: Image.Image, mask: Image.Image, stops, y0: float, y1: float, alpha: float = 1.0):
    m = np.array(mask).astype(np.float32) / 255.0
    if alpha < 1.0:
        m = m * alpha
    yy = np.linspace(0, H, H2, dtype=np.float32)[:, None]
    t = np.clip((yy - y0) / max(1e-6, (y1 - y0)), 0.0, 1.0)
    rgb = np.zeros((H2, W2, 3), dtype=np.float32)
    for i in range(3):
        cs = [st[1][i] for st in stops]
        ts = [st[0] for st in stops]
        rgb[..., i] = np.interp(t, ts, cs)
    layer = np.concatenate([rgb, (m * 255.0)[..., None]], axis=-1).astype(np.uint8)
    base.alpha_composite(Image.fromarray(layer, "RGBA"))


def paste_shadow(base: Image.Image, mask: Image.Image, blur: float, color, alpha: float, dx: float = 0, dy: float = 0):
    m = mask.filter(ImageFilter.GaussianBlur(radius=blur * S))
    arr = np.zeros((H2, W2, 4), dtype=np.uint8)
    arr[..., 0] = color[0]
    arr[..., 1] = color[1]
    arr[..., 2] = color[2]
    arr[..., 3] = np.clip(np.array(m).astype(np.float32) * alpha, 0, 255).astype(np.uint8)
    img = Image.fromarray(arr, "RGBA")
    if dx or dy:
        base.alpha_composite(img, (int(round(dx * S)), int(round(dy * S))))
    else:
        base.alpha_composite(img)


def paste_shadow_gold(base: Image.Image, mask: Image.Image, blur: float, alpha: float):
    m = mask.filter(ImageFilter.GaussianBlur(radius=blur * S))
    arr = np.zeros((H2, W2, 4), dtype=np.uint8)
    arr[..., 0], arr[..., 1], arr[..., 2] = GOLD_LIGHT
    arr[..., 3] = np.clip(np.array(m).astype(np.float32) * alpha, 0, 255).astype(np.uint8)
    base.alpha_composite(Image.fromarray(arr, "RGBA"))


def paste_sparkle(base: Image.Image, cx: float, cy: float, r: float, alpha: float = 0.9, glow: bool = True):
    """Four-point champagne sparkle drawn at 2x."""
    size = int(round(r * 6 * S))
    layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    c = size / 2.0
    rr = r * S
    k = 0.14
    pts = [
        (c, c - rr),
        (c + rr * k, c - rr * k),
        (c + rr, c),
        (c + rr * k, c + rr * k),
        (c, c + rr),
        (c - rr * k, c + rr * k),
        (c - rr, c),
        (c - rr * k, c - rr * k),
    ]
    d.polygon(pts, fill=(251, 240, 210, int(255 * alpha)))
    d.ellipse([c - rr * 0.13, c - rr * 0.13, c + rr * 0.13, c + rr * 0.13], fill=(255, 255, 255, int(255 * alpha)))
    if glow:
        gl = layer.filter(ImageFilter.GaussianBlur(radius=rr * 0.45))
        base.alpha_composite(gl, (int(round(cx * S - c)), int(round(cy * S - c))))
    base.alpha_composite(layer, (int(round(cx * S - c)), int(round(cy * S - c))))


# --------------------------------------------------------------- frame/rules


def draw_ornament_rule(base: Image.Image, x0: float, x1: float, y: float, alpha: float = 0.85, diamond_at_start: bool = True):
    w = int(round((x1 - x0) * S))
    h = int(round(12 * S))
    layer = Image.new("RGBA", (max(1, w), h), (0, 0, 0, 0))
    arr = np.zeros((h, w, 4), dtype=np.uint8)
    t = np.linspace(0, 1, w, dtype=np.float32)[None, :]
    # thin gradient line centered vertically
    yy = np.arange(h, dtype=np.float32)[:, None] / S
    line = np.exp(-((yy - 6.0) / 0.7) ** 2)
    fade = (1.0 - t) ** 0.8
    arr[..., 0], arr[..., 1], arr[..., 2] = GOLD
    arr[..., 3] = np.clip(line * fade * 255.0 * alpha, 0, 255).astype(np.uint8)
    base.alpha_composite(Image.fromarray(arr, "RGBA"), (int(round(x0 * S)), int(round((y - 6) * S))))
    if diamond_at_start:
        d = ImageDraw.Draw(base)
        cx = x0
        r = 4.2
        pts = [(cx * S, (y - r) * S), ((cx + r) * S, y * S), (cx * S, (y + r) * S), ((cx - r) * S, y * S)]
        d.polygon(pts, fill=(*GOLD_LIGHT, int(255 * alpha)))


def draw_frame(base: Image.Image):
    mask = Image.new("L", (W2, H2), 0)
    d = ImageDraw.Draw(mask)
    inset = 22
    d.rounded_rectangle(
        [inset * S, inset * S, (W - inset) * S, (H - inset) * S],
        radius=26 * S,
        outline=255,
        width=int(round(1.7 * S)),
    )
    # gradient gold along the frame
    yy, xx = np.mgrid[0:H2, 0:W2].astype(np.float32)
    tg = np.clip((xx / W2 * 0.45 + yy / H2 * 0.55), 0, 1)
    rgb = np.zeros((H2, W2, 3), dtype=np.float32)
    _fill_gradient(rgb, tg, [(0.0, GOLD_SHEEN), (0.35, GOLD_LIGHT), (0.7, GOLD), (1.0, GOLD_DEEP)])
    m = np.array(mask).astype(np.float32) / 255.0
    layer = np.concatenate([rgb, (m * 235.0)[..., None]], axis=-1).astype(np.uint8)
    base.alpha_composite(Image.fromarray(layer, "RGBA"))

    # inner hairline ring, quiet
    mask2 = Image.new("L", (W2, H2), 0)
    d2 = ImageDraw.Draw(mask2)
    d2.rounded_rectangle(
        [(inset + 7) * S, (inset + 7) * S, (W - inset - 7) * S, (H - inset - 7) * S],
        radius=20 * S,
        outline=255,
        width=int(round(0.9 * S)),
    )
    m2 = np.array(mask2).astype(np.float32) / 255.0 * 0.28
    layer2 = np.concatenate([rgb, (m2 * 255.0)[..., None]], axis=-1).astype(np.uint8)
    base.alpha_composite(Image.fromarray(layer2, "RGBA"))

    # corner diamonds
    dd = ImageDraw.Draw(base)
    for cx, cy in [(inset, inset), (W - inset, inset), (inset, H - inset), (W - inset, H - inset)]:
        r = 4.6
        pts = [(cx * S, (cy - r) * S), ((cx + r) * S, cy * S), (cx * S, (cy + r) * S), ((cx - r) * S, cy * S)]
        dd.polygon(pts, fill=(*GOLD_LIGHT, 240))


def draw_chip(base: Image.Image, x: float, y: float, text: str, size: float = 12.5, track: float = 2.8, h: float = 34.0) -> float:
    """A small velvet-glass pill with a champagne-gold hairline (echoes the game HUD chips)."""
    font = ImageFont.truetype(FONT_SANS_MED, int(round(size * S)))
    tw = sum(font.getlength(ch) for ch in text) / S + track * (len(text) - 1)
    pad = 20.0
    w = tw + pad * 2
    # glass fill
    layer = Image.new("RGBA", (int(round(w * S)), int(round(h * S))), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.rounded_rectangle([0, 0, layer.width - 1, layer.height - 1], radius=h * S / 2, fill=(22, 14, 42, 150))
    base.alpha_composite(layer, (int(round(x * S)), int(round(y * S))))
    # hairline gold border via mask + gradient
    mask = Image.new("L", (int(round(w * S)), int(round(h * S))), 0)
    dm = ImageDraw.Draw(mask)
    dm.rounded_rectangle([0, 0, mask.width - 1, mask.height - 1], radius=h * S / 2, outline=255, width=int(round(1.1 * S)))
    m = np.array(mask).astype(np.float32) / 255.0 * 0.62
    rgb = np.zeros((mask.height, mask.width, 3), dtype=np.float32)
    ty = np.linspace(0, 1, mask.height, dtype=np.float32)[:, None]
    for i in range(3):
        rgb[..., i] = np.interp(ty, [0, 0.5, 1], [GOLD_SHEEN[i], GOLD[i], GOLD_DEEP[i]])
    bd = np.concatenate([rgb, (m * 255.0)[..., None]], axis=-1).astype(np.uint8)
    base.alpha_composite(Image.fromarray(bd, "RGBA"), (int(round(x * S)), int(round(y * S))))
    # label
    mtext, _ = runs_mask([(text, None, 0)], x + pad, y + h / 2 + size * 0.36, FONT_SANS_MED, size, tracking=track)
    paste_mask_gradient(base, mtext, [(0.0, GOLD_SHEEN), (0.5, GOLD_LIGHT), (1.0, GOLD_MID)], y + 4, y + h - 4, alpha=0.95)
    return w


# --------------------------------------------------------------------- main


def main() -> None:
    bg = build_background()
    base = Image.fromarray(bg, "RGB").convert("RGBA")

    # ---- character cluster: a balanced luxury arc/triangle of real game sprites
    # order: back rows first so front bubbles overlap them naturally
    place_medallion(base, ASSETS / "bubbles" / "gold.webp", 862, 170, 236, gloss=0.16, glow=0.30)  # Golden Crown King Komi (hero)
    place_medallion(base, ASSETS / "bubbles" / "pink.webp", 706, 318, 150, gloss=0.18, glow=0.22)  # Ribbon Komi
    place_medallion(base, ASSETS / "bubbles" / "sky.webp", 1042, 314, 150, gloss=0.17, glow=0.22)  # Hanbok Komi
    place_medallion(base, ASSETS / "bubbles" / "mint.webp", 760, 488, 162, gloss=0.17, glow=0.22)  # Beret Momo
    place_medallion(base, ASSETS / "chars" / "royal.webp", 952, 470, 190, gloss=0.13, glow=0.24)  # Royal Couple Komi & Momo

    # ---- outer champagne-gold hairline frame
    draw_frame(base)

    # ---- typography: local supersampled masks copied onto the 2x canvas
    # (the helpers above render straight into W2 x H2 space)

    # Title: fitted serif wordmark
    title_size = 112.0
    while True:
        w_word = (
            text_width("KOMI", FONT_SERIF, title_size, 2.4)
            + 16
            + text_width("&", FONT_SERIF, title_size, 0)
            + 16
            + text_width("MOMO", FONT_SERIF, title_size, 2.4)
        )
        if w_word <= 600:
            break
        title_size -= 1
    title_x = 84.0
    title_base = 246.0
    # split ampersand to gold: rebuild KOMI & MOMO masks separately
    kw = text_width("KOMI", FONT_SERIF, title_size, 2.4)
    amp_w = text_width("&", FONT_SERIF, title_size, 0)
    x_k = title_x
    x_amp = title_x + kw + 16
    x_m = x_amp + amp_w + 16
    m_k, _ = runs_mask([("KOMI", None, 0)], x_k, title_base, FONT_SERIF, title_size, tracking=2.4, stroke=1)
    m_amp, _ = runs_mask([("&", None, 0)], x_amp, title_base, FONT_SERIF, title_size, tracking=0, stroke=1)
    m_m, _ = runs_mask([("MOMO", None, 0)], x_m, title_base, FONT_SERIF, title_size, tracking=2.4, stroke=1)

    # soft dark drop + faint warm glow behind the whole title
    for mm in (m_k, m_amp, m_m):
        paste_shadow(base, mm, 9.0, (4, 2, 12), 0.72, 0, 4.0)
        paste_shadow_gold(base, mm, 18.0, 0.16)
    y_title_top = title_base - title_size * 0.82
    y_title_bot = title_base + 2.0
    paste_mask_gradient(base, m_k, [(0.0, (255, 252, 244)), (0.42, IVORY), (1.0, (226, 206, 172))], y_title_top, y_title_bot)
    paste_mask_gradient(base, m_amp, [(0.0, GOLD_SHEEN), (0.45, GOLD_LIGHT), (0.8, GOLD_MID), (1.0, GOLD_DEEP)], y_title_top, y_title_bot)
    paste_mask_gradient(base, m_m, [(0.0, (255, 252, 244)), (0.42, IVORY), (1.0, (226, 206, 172))], y_title_top, y_title_bot)

    # ornament hairline rule
    draw_ornament_rule(base, 86, 640, 276, alpha=0.8)

    # BUBBLE SHOOTER — tracked modern caps in champagne gold
    sub_size = 31.0
    sub_track = 11.5
    sub_text = "BUBBLE SHOOTER"
    m_sub, _ = runs_mask([(sub_text, None, 0)], 88, 318, FONT_SANS_MED, sub_size, tracking=sub_track)
    paste_shadow(base, m_sub, 5.0, (4, 2, 12), 0.6, 0, 2.0)
    paste_mask_gradient(base, m_sub, [(0.0, GOLD_SHEEN), (0.4, GOLD_LIGHT), (0.75, GOLD_MID), (1.0, GOLD_DEEP)], 290, 324)

    # Korean subtitle: ivory segments, gold separators and number
    kr_size = 24.0
    kr_track = 0.3
    segs = [
        ("코미 & 모모 버블 슈터", IVORY),
        ("  ·  ", GOLD_LIGHT),
        ("20", GOLD_LIGHT),
        (" 스테이지", IVORY),
        ("  ·  ", GOLD_LIGHT),
        ("캐릭터 도감", IVORY),
    ]
    # measure per segment
    widths = [text_width(txt, FONT_KR, kr_size, kr_track) for txt, _ in segs]
    total_kr = sum(widths)
    if total_kr > 560:
        kr_size = kr_size * 560 / total_kr
        widths = [text_width(txt, FONT_KR, kr_size, kr_track) for txt, _ in segs]
        total_kr = sum(widths)
    kx = 88.0
    seg_layers = []
    kr_base = 374.0
    for (txt, col), wseg in zip(segs, widths):
        mseg, _ = runs_mask([(txt, None, 0)], kx, kr_base, FONT_KR, kr_size, tracking=kr_track)
        seg_layers.append((mseg, col))
        kx += wseg
    # soft shadow once for the whole line
    union = Image.new("L", (W2, H2), 0)
    for mseg, _ in seg_layers:
        union = Image.composite(Image.new("L", (W2, H2), 255), union, mseg)
    paste_shadow(base, union, 5.0, (4, 2, 12), 0.55, 0, 2.0)
    for mseg, col in seg_layers:
        paste_mask_gradient(base, mseg, [(0.0, col), (1.0, col)], kr_base - 30, kr_base + 10, alpha=0.94)

    # three velvet-glass feature chips
    chip_y = 408.0
    cx_chip = 86.0
    for label in ("20 STAGES", "CHARACTER COLLECTION", "BOMB · RAINBOW"):
        wch = draw_chip(base, cx_chip, chip_y, label)
        cx_chip += wch + 12.0

    # bottom signature: hairline + AJAK STUDIO
    draw_ornament_rule(base, 86, 260, 566, alpha=0.55, diamond_at_start=True)
    m_sig, _ = runs_mask([("AJAK STUDIO", None, 0)], 86, 596, FONT_SANS_MED, 14.0, tracking=6.0)
    paste_mask_gradient(base, m_sig, [(0.0, GOLD_LIGHT), (1.0, GOLD_MID)], 580, 600, alpha=0.92)

    # small little index line top-left: "20 STAGES · CHARACTER COLLECTION" could clutter; keep it clean.

    # ---- sparkles
    paste_sparkle(base, 1070, 96, 9.5, 0.95)
    paste_sparkle(base, 702, 92, 6.0, 0.85)
    paste_sparkle(base, 1126, 470, 7.0, 0.8)
    paste_sparkle(base, 600, 470, 5.0, 0.7)
    paste_sparkle(base, 540, 124, 5.5, 0.75)
    paste_sparkle(base, 966, 92, 4.5, 0.7)

    # ---- downsample to 1200x630
    final = base.convert("RGB").resize((W, H), Image.LANCZOS)
    OUT_PUBLIC.parent.mkdir(parents=True, exist_ok=True)
    OUT_PREVIEW.parent.mkdir(parents=True, exist_ok=True)
    final.save(OUT_PUBLIC, "JPEG", quality=92, progressive=True, optimize=True)
    final.save(OUT_PREVIEW, "JPEG", quality=92, progressive=True, optimize=True)
    print("wrote", OUT_PUBLIC, OUT_PUBLIC.stat().st_size, "bytes")
    print("wrote", OUT_PREVIEW, OUT_PREVIEW.stat().st_size, "bytes")
    print("title width", w_word, "size", title_size)
    print("korean subtitle width", total_kr, "size", kr_size)
    print("chip end x", cx_chip)


if __name__ == "__main__":
    main()
