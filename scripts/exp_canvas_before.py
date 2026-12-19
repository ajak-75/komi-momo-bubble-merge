#!/usr/bin/env python3
"""Experiment helper: capture BEFORE screenshots of the HTML-UI build at 390x844.

Serves docs/ locally (the untouched main build), drives the exposed window.__kmb
handle and saves screenshots to /workspace/downloads/bubble-before-*.png.
"""

import json
import os
import pathlib
import subprocess
import sys
import time

from playwright.sync_api import sync_playwright

BASE = pathlib.Path("/workspace/work/komi-momo-bubble-merge/docs")
OUT = pathlib.Path("/workspace/downloads")
PORT = 4213

BOT_JS = """
window.__bot = {
  cols(row) { return ((row % 2) + 2) % 2 === 0 ? 8 : 7; },
  below(row) { return ((row % 2) + 2) % 2 === 0 ? -1 : 0; },
  neighbors(r, c) {
    const out = [[r, c - 1], [r, c + 1]];
    for (const dr of [-1, 1]) {
      out.push([r + dr, c + this.below(r)]);
      out.push([r + dr, c + this.below(r) + 1]);
    }
    return out.filter(([rr, cc]) => cc >= 0 && cc < this.cols(rr));
  },
  cluster(g, r, c, color) {
    const seen = new Set([r + ',' + c]);
    const queue = [[r, c]];
    let n = 1;
    while (queue.length) {
      const [cr, cc] = queue.pop();
      for (const [nr, nc] of this.neighbors(cr, cc)) {
        const key = nr + ',' + nc;
        if (seen.has(key)) continue;
        const b = g.bubbleAt(nr, nc);
        if (!b || b.color !== color) continue;
        seen.add(key);
        n += 1;
        queue.push([nr, nc]);
      }
    }
    return n;
  },
  aim(g) {
    const mission = g.mission;
    let best = 0;
    let bestScore = -1e9;
    for (let a = -1.3; a <= 1.31; a += 0.02) {
      g.setAngle(a);
      const { cell } = g.aim();
      if (!cell) continue;
      if (g.bubbleAt(cell.row, cell.col)) continue;
      const size = this.cluster(g, cell.row, cell.col, g.current);
      let score = size >= 3 ? 100 + size * 20 : 0;
      let same = 0;
      for (const [nr, nc] of this.neighbors(cell.row, cell.col)) {
        if (g.bubbleAt(nr, nc)?.color === g.current) same += 1;
      }
      score += same * 6;
      if (mission && mission.kind === 'target' && g.current === mission.color) score *= 1.3;
      if (score > bestScore) { bestScore = score; best = a; }
    }
    g.setAngle(best);
    return bestScore;
  },
  shoot() { const g = window.__kmb.game; this.aim(g); g.fire(); },
};
"""

SAVE = {
    "version": 3,
    "best": 18420,
    "level": 6,
    "runs": 9,
    "stars": {"1": 3, "2": 2, "3": 3, "4": 2, "5": 3},
    "coins": 480,
    "items": {"bomb": 2, "rainbow": 1},
    "stamps": 6,
    "settings": {"sfx": True, "bgm": True, "lang": "ko"},
}


def shoot_n(page, n):
    for _ in range(n):
        page.wait_for_function("() => window.__kmb.game.phase === 'ready'", timeout=6000)
        page.evaluate("() => window.__bot.shoot()")
        page.wait_for_function("() => window.__kmb.game.phase !== 'flying'", timeout=6000)
        page.wait_for_timeout(90)


def main() -> None:
    env = dict(os.environ)
    home = os.path.expanduser("~")
    env["LD_LIBRARY_PATH"] = ":".join(
        [
            f"{home}/.local/browserlibs",
            "/workspace/work/.toolchain/libs/root/usr/lib/x86_64-linux-gnu",
            "/workspace/work/.toolchain/libs/extra/lib/x86_64-linux-gnu",
        ]
    )
    httpd = subprocess.Popen(
        [sys.executable, "-m", "http.server", str(PORT), "--bind", "127.0.0.1"],
        cwd=str(BASE),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    time.sleep(1.2)
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(env=env)
            ctx = browser.new_context(
                viewport={"width": 390, "height": 844},
                device_scale_factor=2,
                is_mobile=True,
                has_touch=True,
                locale="ko-KR",
            )
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            page.on(
                "console",
                lambda msg: errors.append(f"console.{msg.type}: {msg.text}")
                if msg.type == "error"
                else None,
            )
            page.add_init_script(
                "localStorage.setItem('kmb.save.v3', %s)"
                % json.dumps(json.dumps(SAVE, ensure_ascii=False))
            )
            page.goto(f"http://127.0.0.1:{PORT}/index.html", wait_until="networkidle")
            page.wait_for_timeout(1000)
            page.evaluate(BOT_JS)
            page.screenshot(path=str(OUT / "bubble-before-menu.png"))

            page.click("#btnContinue")
            page.wait_for_timeout(600)
            shoot_n(page, 10)
            page.wait_for_timeout(200)
            page.screenshot(path=str(OUT / "bubble-before-play.png"))
            print(
                "before:",
                page.evaluate(
                    "() => [window.__kmb.game.level, window.__kmb.game.shots, window.__kmb.game.count, window.__kmb.game.mission && window.__kmb.game.mission.goal]"
                ),
            )
            print("errors:", errors[:5])
            browser.close()
    finally:
        httpd.terminate()


if __name__ == "__main__":
    main()
