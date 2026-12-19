#!/usr/bin/env python3
"""Experiment helper: verify the Canvas-UI build in headless Chromium at 390x844.

Serves docs/ locally, drives the game through real pointer taps on the canvas
hit regions exposed by window.__kmb, and saves the AFTER screenshots:

  downloads/bubble-after-menu.png
  downloads/bubble-after-play.png
  downloads/bubble-after-action.png
  downloads/bubble-after-clear.png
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
PORT = 4214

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


def hit_center(page, hit_id):
    return page.evaluate(
        """(id) => {
            const hs = window.__kmb.hits().filter((h) => h.id === id);
            if (!hs.length) return null;
            const h = hs[0];
            const x = h.kind === 'circle' ? h.x : h.x + h.w / 2;
            const y = h.kind === 'circle' ? h.y : h.y + h.h / 2;
            return window.__kmb.toClient(x, y);
        }""",
        hit_id,
    )


def tap_hit(page, hit_id, settle=350):
    pt = hit_center(page, hit_id)
    if not pt:
        raise RuntimeError(f"no hit region for {hit_id}")
    page.mouse.move(pt["x"], pt["y"])
    page.mouse.down()
    page.wait_for_timeout(70)
    page.mouse.up()
    page.wait_for_timeout(settle)
    return pt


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
            page.wait_for_timeout(1300)
            page.evaluate(BOT_JS)
            print("menu hits:", [h["id"] for h in page.evaluate("() => window.__kmb.hits()")])
            page.screenshot(path=str(OUT / "bubble-after-menu.png"))

            # Real tap on the canvas CONTINUE button
            tap_hit(page, "continue", settle=500)
            print("screen after continue:", page.evaluate("() => window.__kmb.screen()"))
            print(
                "game:",
                page.evaluate(
                    "() => [window.__kmb.game.level, window.__kmb.game.shots, window.__kmb.game.count, window.__kmb.game.cfg.dropEvery, window.__kmb.game.shotsUntilRow]"
                ),
            )

            # Play a bunch of shots, then pose for the play screenshot
            for _ in range(8):
                page.wait_for_function("() => window.__kmb.game.phase === 'ready'", timeout=6000)
                page.evaluate("() => window.__bot.shoot()")
                page.wait_for_function("() => window.__kmb.game.phase !== 'flying'", timeout=6000)
                page.wait_for_timeout(120)
            page.wait_for_timeout(500)
            page.screenshot(path=str(OUT / "bubble-after-play.png"))
            print(
                "play state:",
                page.evaluate(
                    "() => [window.__kmb.game.level, window.__kmb.game.shots, window.__kmb.game.count, window.__kmb.game.shotsUntilRow, window.__kmb.state().parLeft]"
                ),
            )

            # Action shot: fire and catch the bubble mid-flight (trail + recoil)
            page.wait_for_function("() => window.__kmb.game.phase === 'ready'", timeout=6000)
            page.evaluate("() => window.__bot.aim(window.__kmb.game)")
            page.wait_for_timeout(160)
            page.evaluate("() => window.__kmb.game.fire()")
            page.wait_for_timeout(85)
            page.screenshot(path=str(OUT / "bubble-after-action.png"))
            page.wait_for_function("() => window.__kmb.game.phase !== 'flying'", timeout=6000)
            page.wait_for_timeout(120)

            # Bring the mission home for the clear overlay
            page.evaluate(
                """() => {
                    const g = window.__kmb.game;
                    if (g.mission) g.mission.goal = Math.max(1, g.missionProgress().have + 2);
                }"""
            )
            for _ in range(30):
                if page.evaluate("() => window.__kmb.game.phase") == "cleared":
                    break
                page.wait_for_function("() => window.__kmb.game.phase === 'ready'", timeout=6000)
                page.evaluate("() => window.__bot.shoot()")
                page.wait_for_function("() => window.__kmb.game.phase !== 'flying'", timeout=6000)
                page.wait_for_timeout(120)
            print("cleared:", page.evaluate("() => window.__kmb.game.phase"))
            page.wait_for_timeout(300)
            page.screenshot(path=str(OUT / "bubble-after-banner.png"))
            page.wait_for_timeout(2500)
            page.screenshot(path=str(OUT / "bubble-after-clear.png"))
            print("clear hits:", [h["id"] for h in page.evaluate("() => window.__kmb.hits()")])

            # Back to the menu through the canvas button, then PLAY from stage 1
            tap_hit(page, "clearMenu", settle=500)
            print("after clearMenu:", page.evaluate("() => window.__kmb.screen()"))
            tap_hit(page, "play", settle=700)
            print("after play:", page.evaluate("() => [window.__kmb.screen(), window.__kmb.game.level]"))
            page.wait_for_timeout(500)
            page.screenshot(path=str(OUT / "bubble-after-stage1.png"))

            # Finish stage 1: the NEW CHARACTER unlock card + NEXT unlock teaser
            page.evaluate(
                """() => {
                    const g = window.__kmb.game;
                    if (g.mission) g.mission.goal = Math.max(1, g.missionProgress().have + 2);
                }"""
            )
            for _ in range(30):
                if page.evaluate("() => window.__kmb.game.phase") == "cleared":
                    break
                page.wait_for_function("() => window.__kmb.game.phase === 'ready'", timeout=6000)
                page.evaluate("() => window.__bot.shoot()")
                page.wait_for_function("() => window.__kmb.game.phase !== 'flying'", timeout=6000)
                page.wait_for_timeout(120)
            page.wait_for_timeout(3200)
            page.screenshot(path=str(OUT / "bubble-after-unlock.png"))
            print("stage1 clear hits:", [h["id"] for h in page.evaluate("() => window.__kmb.hits()")])

            # Next stage, then the pause panel
            tap_hit(page, "nextStage", settle=600)
            print("after nextStage:", page.evaluate("() => [window.__kmb.screen(), window.__kmb.game.level]"))
            tap_hit(page, "pause", settle=600)
            page.screenshot(path=str(OUT / "bubble-after-pause.png"))
            print("pause hits:", [h["id"] for h in page.evaluate("() => window.__kmb.hits()")])
            tap_hit(page, "resume", settle=400)

            # Stage 20: the tightest tension badge (6 colours + DROP 5)
            page.evaluate("() => window.__kmb.game.startLevel(20)")
            page.wait_for_timeout(700)
            page.screenshot(path=str(OUT / "bubble-after-stage20.png"))
            print(
                "stage20:",
                page.evaluate(
                    "() => [window.__kmb.game.level, window.__kmb.game.cfg.dropEvery, window.__kmb.game.shotsUntilRow, window.__kmb.game.cfg.colors.length]"
                ),
            )

            # Danger state: two ceiling drops bring the stack down toward the line
            page.evaluate("() => { const g = window.__kmb.game; for (let i = 0; i < 5; i++) g.dropRow(); }")
            page.wait_for_timeout(500)
            print("danger:", page.evaluate("() => [window.__kmb.game.phase, window.__kmb.game.pressure().toFixed(2), window.__kmb.game.topRow]"))
            page.screenshot(path=str(OUT / "bubble-after-danger.png"))
            print("errors:", errors[:8])
            browser.close()
    finally:
        httpd.terminate()


if __name__ == "__main__":
    main()
