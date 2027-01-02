import { MAX_AIM_ANGLE } from './core/aim';
import { AudioEngine } from './audio';
import { BOMB_PRICE, COLOR_ORDER, COLORS, RAINBOW_PRICE } from './core/config';
import { BubbleShooter } from './core/game';
import { starCharge, type Mission } from './core/missions';
import { payFor, clearReward, type Reward } from './core/rewards';
import { createRng } from './core/rng';
import { TOTAL_STAGES, stageSpec } from './core/stages';
import {
  SAVE_KEY,
  bankReward,
  loadSave,
  recordRun,
  recordStars,
  rememberLevel,
  spendCoins,
  spendItem,
  starsOf,
  totalStars,
  writeSave,
  type SaveData,
} from './core/storage';
import type { Lang, SpecialKind } from './core/types';
import { nextUnlock, unlockAt, unlockedChars } from './core/unlocks';
import { missionReason, missionUnit, t } from './i18n';
import { Renderer } from './render';
import { HUD_H, type Screen, type UiClear, type UiOver, type UiState } from './ui';

const num = (value: number): string => Math.floor(value).toLocaleString();

/** Tap reach of the bubble sitting on the muzzle (world units). */
const BUBBLE_HIT = 62;
/** How long the board holds still on a clear, before the panel takes over. */
const CLEAR_BEAT = 2000;

/** Everything the clear panel needs, captured the moment the mission ends. */
interface ClearInfo {
  level: number;
  bonus: number;
  shotBonus: number;
  stars: number;
  final: boolean;
  reason: string;
  banner: string;
  reward: Reward;
}

export async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('gameCanvas') as HTMLCanvasElement | null;
  if (!canvas) throw new Error('missing #gameCanvas');
  const renderer = new Renderer(canvas);
  await renderer.load();
  const ui = renderer.ui;

  const audio = new AudioEngine();
  ui.onTap = (pitch) => audio.playTap(pitch);
  ui.onStamp = (i) => audio.playStamp(i);

  let save: SaveData = loadSave(localStorage);
  let lang: Lang = save.settings.lang;
  audio.sfxEnabled = save.settings.sfx;
  audio.bgmEnabled = save.settings.bgm;

  const game = new BubbleShooter(createRng((Date.now() ^ 0x5eed) >>> 0), renderer.worldHeight);
  game.setHeight(renderer.resize());

  let screen: Screen = 'menu';
  let paused = false;
  let aiming = false;
  /** A pointer that went down on the muzzle never fires — two taps swap instead. */
  let cannonHeld = false;
  let lastCannonTap = 0;
  /** ★ of the stage just cleared: they pay into the next stage's gauge. */
  let pendingStars = 0;
  /** While a clear is being announced the board is held still. */
  let pendingClear: ClearInfo | null = null;
  let clearBeatUntil = 0;
  let clearView: UiClear | null = null;
  let overView: UiOver | null = null;
  let bannerView: { title: string; body: string } | null = null;
  let toast: { text: string; until: number } | null = null;
  /** Bounces of the shot in the air, so the wall knock climbs in pitch. */
  let shotBounces = 0;

  function persist(): void {
    writeSave(localStorage, save);
  }

  /* ------------------------------------------------------------- copy bits */

  function missionLabel(m: Mission): string {
    if (m.kind === 'target' && m.color) return `${COLORS[m.color].name[lang]} ${t(lang, 'missionTarget')}`;
    if (m.kind === 'rescue') return t(lang, 'missionRescue');
    if (m.kind === 'clear') return t(lang, 'missionClear');
    return t(lang, 'missionPop');
  }

  /** The reward as separate chips, so a narrow phone wraps between them. */
  function rewardParts(reward: Reward): string[] {
    const parts = [`🪙 +${num(reward.coins)} ${t(lang, 'coinUnit')}`];
    if (reward.bomb > 0) parts.push(`💣 ${t(lang, 'bombName')} +${reward.bomb}`);
    if (reward.rainbow > 0) parts.push(`🌈 ${t(lang, 'rainbowName')} +${reward.rainbow}`);
    if (reward.stamps > 0) parts.push(`🎖 ${t(lang, 'stampName')} +${reward.stamps}`);
    return parts;
  }

  let toastTimer = 0;
  function showToast(text: string, ms = 1800): void {
    toast = { text, until: performance.now() + ms };
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toast = null;
    }, ms);
  }

  function hideToast(): void {
    window.clearTimeout(toastTimer);
    toast = null;
  }

  /* --------------------------------------------------------------- screens */

  function setLang(next: Lang): void {
    lang = next;
    save = { ...save, settings: { ...save.settings, lang } };
    persist();
    document.documentElement.lang = lang;
    document.title = `KOMI & MOMO ${t(lang, 'title')}`;
  }

  function showMenu(): void {
    screen = 'menu';
    paused = true;
    ui.closeAlbum();
    hideToast();
    pendingClear = null;
    clearView = null;
    overView = null;
    bannerView = null;
    aiming = false;
    renderer.setAiming(false);
  }

  function startGame(stage: number, score = 0): void {
    audio.unlock();
    game.score = score;
    game.startLevel(Math.min(TOTAL_STAGES, stage));
    screen = 'game';
    paused = false;
    pendingStars = 0;
    pendingClear = null;
    clearView = null;
    overView = null;
    bannerView = null;
    shotBounces = 0;
    aiming = false;
    renderer.setAiming(false);
    // First run teaches the controls; after that every stage opens with its mission.
    if (save.runs === 0) showToast(t(lang, 'tapHint'), 3200);
    else announceMission();
  }

  function announceMission(): void {
    const m = game.mission;
    if (!m) return;
    const name = stageSpec(game.level).name[lang];
    showToast(`${t(lang, 'stage')} ${game.level} · ${name} — ${missionLabel(m)}`, 2400);
  }

  function showPause(): void {
    // The half second between the last pop and the clear panel is not pausable:
    // the panel is already on its way.
    if (screen !== 'game' || pendingClear) return;
    screen = 'pause';
    paused = true;
    aiming = false;
    renderer.setAiming(false);
    hideToast();
    save = rememberLevel(save, game.score, game.level);
    persist();
  }

  function resume(): void {
    if (screen !== 'pause') return;
    screen = 'game';
    paused = false;
  }

  function showOver(reason: 'line' = 'line'): void {
    screen = 'over';
    paused = true;
    hideToast();
    const isRecord = game.score > save.best;
    save = recordRun(save, game.score, game.level);
    persist();
    overView = {
      score: num(game.score),
      stageLine: `${game.level} / ${TOTAL_STAGES}`,
      record: isRecord,
    };
    void reason;
  }

  function announceClear(info: ClearInfo): void {
    screen = 'game';
    paused = true;
    pendingClear = info;
    clearBeatUntil = performance.now() + CLEAR_BEAT;
    bannerView = { title: t(lang, 'missionComplete'), body: info.banner };
  }

  function showClear(info: ClearInfo): void {
    screen = 'clear';
    paused = true;
    hideToast();
    pendingStars = info.stars;
    bannerView = null;
    const final = info.final;
    const justUnlocked = unlockAt(info.level);
    const ahead = nextUnlock(info.level);
    clearView = {
      level: info.level,
      final,
      title: final ? t(lang, 'grandClear') : t(lang, 'stageClear'),
      grand: final,
      stageLine: `${t(lang, 'stage')} ${info.level} / ${TOTAL_STAGES} · ${stageSpec(info.level).name[lang]}`,
      reason: info.reason,
      shotBonus: info.shotBonus > 0 ? `+${num(info.shotBonus)}` : '0',
      body: final ? t(lang, 'grandBody') : t(lang, 'stageClearBody'),
      gauge: final ? '' : `${t(lang, 'starReward')} +${starCharge(info.stars)}%`,
      score: num(game.score),
      bonus: `+${num(info.bonus)}`,
      starTotal: final ? `${num(totalStars(save))} / ${TOTAL_STAGES * 3}` : num(totalStars(save)),
      stars: info.stars,
      reward: rewardParts(info.reward),
      nextLabel: final ? t(lang, 'playAgain') : t(lang, 'nextStage'),
      unlockedChar: justUnlocked ? { char: justUnlocked.char, name: justUnlocked.name[lang] } : null,
      nextUnlock: ahead ? { stage: ahead.stage, char: ahead.char, name: ahead.name[lang] } : null,
    };
  }

  /* ----------------------------------------------------------------- items */

  /** Pulls a charged bubble out of the bag and loads it on the muzzle. */
  function useItem(kind: SpecialKind): void {
    if (screen !== 'game' || paused) return;
    if (save.items[kind] <= 0) {
      showToast(t(lang, 'itemEmpty'), 2000);
      return;
    }
    if (!game.loadItem(kind)) {
      showToast(t(lang, 'itemBusy'), 1600);
      return;
    }
    save = spendItem(save, kind);
    persist();
    handleEvents();
  }

  function buyItem(kind: 'bomb' | 'rainbow'): void {
    const price = kind === 'bomb' ? BOMB_PRICE : RAINBOW_PRICE;
    const left = payFor(save.coins, price);
    if (left === null) {
      showToast(t(lang, 'notEnoughCoins'), 1600);
      return;
    }
    save = spendCoins(save, price);
    save = bankReward(save, { coins: 0, bomb: kind === 'bomb' ? 1 : 0, rainbow: kind === 'rainbow' ? 1 : 0, stamps: 0 });
    persist();
    audio.playUi();
  }

  function doSwap(): void {
    if (screen !== 'game' || paused || game.phase !== 'ready') return;
    const prev = {
      current: game.current,
      next: game.next,
      currentSpecial: game.currentSpecial,
      nextSpecial: game.nextSpecial,
    };
    game.swap();
    renderer.startSwap(prev);
    handleEvents();
  }

  function toggleSound(): void {
    const on = !(audio.sfxEnabled || audio.bgmEnabled);
    audio.setSfx(on);
    audio.setBgm(on);
    save = { ...save, settings: { ...save.settings, sfx: on, bgm: on } };
    persist();
  }

  function toggleSfx(): void {
    save = { ...save, settings: { ...save.settings, sfx: !audio.sfxEnabled } };
    audio.setSfx(!audio.sfxEnabled);
    persist();
  }

  function toggleBgm(): void {
    save = { ...save, settings: { ...save.settings, bgm: !audio.bgmEnabled } };
    audio.setBgm(!audio.bgmEnabled);
    persist();
  }

  function nextStage(): void {
    if (game.isFinal) {
      startGame(1, 0);
      return;
    }
    game.nextLevel(starCharge(pendingStars));
    screen = 'game';
    paused = false;
    pendingStars = 0;
    clearView = null;
    announceMission();
  }

  const actions: Record<string, () => void> = {
    play: () => startGame(1),
    continue: () => startGame(save.level),
    freshStart: () => startGame(1),
    albumShop: () => ui.openAlbum(),
    sheetClose: () => ui.closeAlbum(),
    sheetScrim: () => ui.closeAlbum(),
    pause: () => showPause(),
    resume: () => resume(),
    pauseRestart: () => startGame(game.level),
    pauseMain: () => showMenu(),
    overRestart: () => startGame(game.level),
    overMain: () => showMenu(),
    nextStage: () => nextStage(),
    clearMenu: () => showMenu(),
    bomb: () => useItem('bomb'),
    rainbow: () => useItem('rainbow'),
    swap: () => doSwap(),
    sound: () => toggleSound(),
    sfx: () => toggleSfx(),
    bgm: () => toggleBgm(),
    lang: () => setLang(lang === 'ko' ? 'en' : 'ko'),
    langPause: () => setLang(lang === 'ko' ? 'en' : 'ko'),
    buyBomb: () => buyItem('bomb'),
    buyRainbow: () => buyItem('rainbow'),
  };

  /* ---------------------------------------------------------------- events */

  function handleEvents(): void {
    for (const ev of game.takeEvents()) {
      switch (ev.type) {
        case 'shoot':
          shotBounces = 0;
          renderer.kickShoot();
          audio.playShoot();
          break;
        case 'wall': {
          shotBounces += 1;
          const p = game.position();
          if (p) renderer.bounceFx(p.x, p.y, 'wall');
          audio.playBounce(shotBounces - 1);
          break;
        }
        case 'pop': {
          for (const cell of ev.cells) {
            const c = game.centerOf(cell.row, cell.col);
            renderer.burst(c.x, c.y, tintColor(ev.color), 5, 0.8);
          }
          // luminous speed streaks from the pop centre: the bigger the pop, the wilder
          renderer.streaks(ev.at.x, ev.at.y, tintColor(ev.color), 6 + Math.min(12, ev.cells.length), 0.8 + Math.min(0.7, ev.cells.length * 0.05));
          if (ev.cells.length >= 5) {
            renderer.burst(ev.at.x, ev.at.y, '#ffe9c4', 8, 1);
            renderer.popup(ev.at.x, ev.at.y - 8, `+${ev.points}`, '#ffe6a8', 30);
            renderer.flashScreen(0.1);
          }
          renderer.shake(2 + Math.min(8, ev.cells.length * 0.9));
          renderer.celebrate(ev.cells.length >= 5 ? 2 : 1);
          // combo call-out on canvas: ×2! ×3! ×4! FEVER!
          if (ev.cells.length >= 8) renderer.banner(t(lang, 'superPop'), '#b6ffd8', 58);
          else renderer.comboBanner(ev.combo);
          audio.playPop(ev.combo, ev.cells.length);
          break;
        }
        case 'drop':
          if (ev.count >= 6) {
            renderer.popup(ev.at.x, ev.at.y, `+${ev.points}`, '#c8ffb0', 26);
            renderer.celebrate(2);
          }
          audio.playDrop(ev.count);
          break;
        case 'bounce':
          audio.playFloor();
          renderer.sparkle(ev.at.x, ev.at.y, '#ffe6a8', 3, 0.6);
          break;
        case 'bomb': {
          for (const cell of ev.cells) {
            const c = game.centerOf(cell.row, cell.col);
            renderer.burst(c.x, c.y, '#ffb072', 4, 0.9);
          }
          renderer.burst(ev.at.x, ev.at.y, '#ffe1a8', 14, 1.3);
          renderer.streaks(ev.at.x, ev.at.y, '#ffb45c', 20, 1.5);
          renderer.popup(ev.at.x, ev.at.y - 10, `+${ev.points}`, '#ffcf94', 32);
          renderer.shake(11);
          renderer.flashScreen(0.24);
          renderer.celebrate(3);
          audio.playBomb();
          break;
        }
        case 'rainbow': {
          for (const cell of ev.cells) {
            const c = game.centerOf(cell.row, cell.col);
            renderer.burst(c.x, c.y, tintColor(ev.color), 4, 0.9);
          }
          renderer.burst(ev.at.x, ev.at.y, '#ffffff', 12, 1.2);
          renderer.streaks(ev.at.x, ev.at.y, '#c8a8ff', 16, 1.3);
          renderer.popup(ev.at.x, ev.at.y - 10, `+${ev.points}`, '#c8f6ff', 30);
          renderer.shake(7);
          renderer.flashScreen(0.18);
          renderer.celebrate(3);
          audio.playSpecial();
          break;
        }
        case 'special':
          renderer.popup(game.launcherX, game.launcherY - 150, t(lang, 'specialReady'), '#ffe6a8', 24);
          audio.playSpecial();
          showToast(ev.kind === 'bomb' ? t(lang, 'specialBomb') : t(lang, 'specialRainbow'), 1500);
          break;
        case 'item':
          ui.pulseSwap();
          audio.playUi();
          showToast(t(lang, 'itemLoaded'), 1400);
          break;
        case 'treasure':
          renderer.burst(ev.at.x, ev.at.y, '#ffe08a', 12, 1.2);
          renderer.sparkle(ev.at.x, ev.at.y, '#ffe08a', 6, 1.1);
          renderer.streaks(ev.at.x, ev.at.y, '#ffe08a', 12, 1.1);
          renderer.popup(ev.at.x, ev.at.y - 12, t(lang, 'treasure'), '#ffe6a8', 26);
          renderer.celebrate(3);
          audio.playSpecial();
          break;
        case 'wave':
          // The ceiling slid a row in: a gentle nudge, nothing louder than that.
          renderer.shake(4);
          audio.playRow();
          break;
        case 'row':
          // The forced-row timer fired: the ceiling drops a row.
          renderer.shake(6);
          audio.playRow();
          showToast(t(lang, 'dropLabel'), 1100);
          break;
        case 'miss':
          break;
        case 'clear': {
          if (ev.final) audio.playGrand();
          else audio.playClear();
          renderer.celebrate(4);
          for (let i = 0; i < 8; i++) {
            renderer.burst(140 + Math.random() * 440, 200 + Math.random() * 320, tintColor(COLOR_ORDER[i % 6]), 4, 1);
          }
          const reward = clearReward(ev.stars, ev.level, save.stamps);
          save = recordStars(save, ev.level, ev.stars);
          save = rememberLevel(save, game.score, Math.min(TOTAL_STAGES, ev.level + 1));
          save = bankReward(save, reward);
          persist();
          const m = game.mission;
          const info: ClearInfo = {
            level: ev.level,
            bonus: ev.bonus,
            shotBonus: ev.shotBonus,
            stars: ev.stars,
            final: ev.final,
            reason: m ? missionReason(lang, m, ev.mission?.goal ?? 0) : '',
            banner: m
              ? `${missionUnit(lang, m)} ${num(ev.mission?.goal ?? 0)}/${num(ev.mission?.goal ?? 0)} ${t(lang, 'doneWord')}`
              : '',
            reward,
          };
          announceClear(info);
          break;
        }
        case 'over':
          audio.playGameOver();
          showOver(ev.reason ?? 'line');
          break;
        case 'swap':
          renderer.pulseSwap();
          ui.pulseSwap();
          audio.playSwap();
          break;
      }
    }
  }

  /* ----------------------------------------------------------------- input */

  function aimAt(clientX: number, clientY: number): void {
    const p = renderer.toGame(clientX, clientY);
    const dx = p.x - game.launcherX;
    const dy = game.launcherY - p.y;
    if (dy < 24) {
      game.setAngle((dx >= 0 ? 1 : -1) * MAX_AIM_ANGLE * 0.9);
      return;
    }
    game.setAngle(Math.atan2(dx, dy));
  }

  let activeHit: string | null = null;

  canvas.addEventListener('pointerdown', (e) => {
    audio.unlock();
    const wp = renderer.toWorld(e.clientX, e.clientY);
    const hit = ui.pointerDown(wp.x, wp.y);
    if (hit) {
      activeHit = hit;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        /* capture is a nicety, taps still work without it */
      }
      return;
    }
    if (screen !== 'game' || paused) return;
    if (game.phase !== 'ready') return;
    const p = renderer.toGame(e.clientX, e.clientY);
    if (Math.hypot(p.x - game.launcherX, p.y - game.launcherY) < BUBBLE_HIT) {
      // A tap on the muzzle never fires: one tap waits, the second swaps.
      const now = performance.now();
      if (now - lastCannonTap < 340) {
        doSwap();
        lastCannonTap = 0;
      } else {
        lastCannonTap = now;
      }
      cannonHeld = true;
      return;
    }
    cannonHeld = false;
    aiming = true;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    renderer.setAiming(true);
    aimAt(e.clientX, e.clientY);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (activeHit) {
      const wp = renderer.toWorld(e.clientX, e.clientY);
      ui.pointerMove(wp.x, wp.y);
      return;
    }
    if (aiming) {
      aimAt(e.clientX, e.clientY);
      return;
    }
    // Desktop: the guide follows the mouse, so the line can be read before clicking.
    if (e.pointerType === 'mouse' && screen === 'game' && !paused && game.phase === 'ready') {
      renderer.setAiming(true);
      aimAt(e.clientX, e.clientY);
    }
  });

  const endPointer = (e: PointerEvent): void => {
    if (activeHit) {
      const wp = renderer.toWorld(e.clientX, e.clientY);
      const id = ui.pointerUp(wp.x, wp.y);
      activeHit = null;
      if (id) {
        const act = actions[id];
        if (act) act();
      }
      return;
    }
    if (cannonHeld) {
      cannonHeld = false;
      renderer.setAiming(false);
      return;
    }
    if (!aiming) return;
    aiming = false;
    renderer.setAiming(false);
    // Fire along the angle already set by pointerdown / pointermove. Re-aiming at the
    // lift point re-read a finger's last wobble (1–2 mm = several degrees) and bent
    // the shot away from the line the player had been aiming.
    if (game.phase === 'ready') game.fire();
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', () => {
    aiming = false;
    cannonHeld = false;
    activeHit = null;
    ui.pointerCancel();
    renderer.setAiming(false);
  });

  window.addEventListener('keydown', (e) => {
    if (screen === 'game' && !paused) {
      if (e.key === 'ArrowLeft') {
        game.setAngle(game.angle - 0.04);
        e.preventDefault();
      } else if (e.key === 'ArrowRight') {
        game.setAngle(game.angle + 0.04);
        e.preventDefault();
      } else if (e.key === ' ' || e.key === 'Enter') {
        if (game.phase === 'ready') {
          game.fire();
          handleEvents();
        }
        e.preventDefault();
      } else if (e.key === 's' || e.key === 'S') {
        doSwap();
      } else if (e.key === 'b' || e.key === 'B') {
        useItem('bomb');
      } else if (e.key === 'r' || e.key === 'R') {
        useItem('rainbow');
      }
    }
    if (e.key === 'Escape') {
      if (screen === 'game') showPause();
      else if (screen === 'pause') resume();
      else if (screen === 'menu' && ui.albumOpen) ui.closeAlbum();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === 'game' && !pendingClear) showPause();
  });

  // Keep the board the same shape as the device leaves for it.
  const onResize = (): void => {
    game.setHeight(renderer.resize());
  };
  window.addEventListener('orientationchange', () => window.setTimeout(onResize, 120));
  window.addEventListener('resize', onResize);
  onResize();

  /* ------------------------------------------------------------ ui state */

  function buildUiState(): UiState {
    const m = game.mission;
    const progress = m ? game.missionProgress() : null;
    const par = m?.par ?? 6;
    const cleared = Math.max(0, Math.min(TOTAL_STAGES, save.level - 1));
    const now = performance.now();
    return {
      screen,
      lang,
      level: game.level,
      totalStages: TOTAL_STAGES,
      stageName: stageSpec(game.level).name[lang],
      mission:
        m && progress
          ? {
              kind: m.kind,
              label: missionLabel(m),
              have: progress.have,
              goal: progress.goal,
              ratio: progress.ratio,
              done: progress.done,
            }
          : null,
      score: game.score,
      parLeft: Math.max(0, par - game.shots),
      dropEvery: game.cfg.dropEvery,
      shotsUntilRow: game.shotsUntilRow,
      coins: save.coins,
      bomb: save.items.bomb,
      rainbow: save.items.rainbow,
      totalStars: totalStars(save),
      best: save.best,
      stamps: save.stamps,
      stars: Array.from({ length: TOTAL_STAGES }, (_, i) => starsOf(save, i + 1)),
      unlocked: unlockedChars(cleared),
      canContinue: save.level > 1,
      continueStage: Math.min(save.level, TOTAL_STAGES),
      charged: game.currentSpecial,
      canBomb: screen === 'game' && !paused && game.phase === 'ready' && !game.currentSpecial,
      canRainbow: screen === 'game' && !paused && game.phase === 'ready' && !game.currentSpecial,
      sfx: audio.sfxEnabled,
      bgm: audio.bgmEnabled,
      clear: screen === 'clear' ? clearView : null,
      over: screen === 'over' ? overView : null,
      banner: bannerView,
      toast: toast && now < toast.until ? { text: toast.text, left: (toast.until - now) / 1000 } : null,
    };
  }

  /* ----------------------------------------------------------------- loop */

  if (typeof (window as unknown as { __kmb?: unknown }).__kmb === 'undefined') {
    (window as unknown as { __kmb?: unknown }).__kmb = {
      game,
      save: () => save,
      key: SAVE_KEY,
      screen: () => screen,
      hits: () =>
        ui.hits.map((h) => ({ id: h.id, kind: h.kind, x: h.x, y: h.y, w: h.w, h: h.h, r: h.r })),
      toClient: (x: number, y: number) => renderer.toClient(x, y),
      hudH: HUD_H,
      state: () => buildUiState(),
      flight: () => renderer.flyingView,
    };
  }

  /* ------------------------------------------------------------ promo links */

  // The title's two real <a href> pills (Ajak Studio ↗ · Ajak ↗) sit over the canvas footer
  // band. CanvasUi reports that band's centre (ui.promoAnchor, world units) on every menu
  // draw; on any other screen — play, pause, clear, game over — the row is hidden at once.
  const promoNav = document.getElementById('promo-row');
  let promoShown = false;
  function syncPromo(): void {
    if (!promoNav) return;
    const anchor = screen === 'menu' && !ui.albumOpen ? ui.promoAnchor : null;
    if (!anchor) {
      if (promoShown) {
        promoNav.hidden = true;
        promoShown = false;
      }
      return;
    }
    const p = renderer.toClient(anchor.x, anchor.y);
    promoNav.style.left = `${p.x.toFixed(2)}px`;
    promoNav.style.top = `${p.y.toFixed(2)}px`;
    if (!promoShown) {
      promoNav.hidden = false;
      promoShown = true;
    }
  }

  let last = performance.now();
  const frame = (now: number): void => {
    const dt = (now - last) / 1000;
    last = now;
    // A clear holds the board still for a beat, then the panel takes over.
    const frozen = pendingClear !== null && now < clearBeatUntil;
    if (screen === 'game' && !paused && !frozen) {
      game.update(dt);
      handleEvents();
    }
    if (pendingClear && now >= clearBeatUntil) {
      const info = pendingClear;
      pendingClear = null;
      showClear(info);
    }
    renderer.render(game, dt, lang, buildUiState());
    syncPromo();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // Leaving the page mid-run keeps the stage the player reached.
  window.addEventListener('pagehide', () => {
    if (screen === 'game' || screen === 'pause') {
      save = rememberLevel(save, game.score, game.level);
    }
    persist();
  });

  document.documentElement.lang = lang;
  document.title = `KOMI & MOMO ${t(lang, 'title')}`;
  showMenu();
}

function tintColor(id: string): string {
  switch (id) {
    case 'violet':
      return '#8d5bff';
    case 'red':
      return '#ff5d6c';
    case 'mint':
      return '#62ecc4';
    case 'pink':
      return '#ff74b8';
    case 'sky':
      return '#6ad4ff';
    default:
      return '#ffcf5c';
  }
}
