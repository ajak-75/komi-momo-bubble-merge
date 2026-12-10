import { MAX_AIM_ANGLE } from './core/aim';
import { AudioEngine } from './audio';
import { COLOR_ORDER, COLORS } from './core/config';
import { BubbleShooter } from './core/game';
import { starCharge } from './core/missions';
import { createRng } from './core/rng';
import { TOTAL_STAGES, stageSpec } from './core/stages';
import {
  SAVE_KEY,
  loadSave,
  recordRun,
  recordStars,
  rememberLevel,
  starsOf,
  totalStars,
  writeSave,
  type SaveData,
} from './core/storage';
import type { Lang } from './core/types';
import type { Mission } from './core/missions';
import { applyStaticText, t } from './i18n';
import { Renderer } from './render';

type Screen = 'menu' | 'game' | 'pause' | 'over' | 'clear';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el as T;
};

const num = (value: number): string => Math.floor(value).toLocaleString();

/** Tap reach of the bubble sitting on the muzzle (world units). */
const BUBBLE_HIT = 62;

export async function bootstrap(): Promise<void> {
  const canvas = $<HTMLCanvasElement>('gameCanvas');
  const renderer = new Renderer(canvas);
  await renderer.load();

  const audio = new AudioEngine();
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

  /* --------------------------------------------------------------- screens */

  const menuEl = $('screenMenu');
  const pauseEl = $('screenPause');
  const overEl = $('screenOver');
  const clearEl = $('screenClear');
  const toastEl = $('toast');

  function hideAll(): void {
    menuEl.hidden = true;
    pauseEl.hidden = true;
    overEl.hidden = true;
    clearEl.hidden = true;
  }

  function persist(): void {
    writeSave(localStorage, save);
  }

  function syncHud(): void {
    $('scoreValue').textContent = num(game.score);
    $('stageValue').textContent = String(game.level);
    $('stageMax').textContent = `/ ${TOTAL_STAGES}`;
    $('stageLabel').textContent = game.isFinal ? t(lang, 'finalBadge') : t(lang, 'stage');
    $('hudBest').textContent = num(Math.max(save.best, game.score));
    const every = Math.max(1, game.cfg.dropEvery);
    const left = Math.max(0, game.shotsUntilRow);
    $('rowFill').style.width = `${Math.round(((every - left) / every) * 100)}%`;
    $<HTMLButtonElement>('btnPause').disabled = screen !== 'game';
    paintRoad($('roadTrack'), game.level);
    syncMission();
  }

  /**
   * The twenty-tick road under the HUD (and on the menu): cleared stages gold,
   * the stage being played lit, the rest waiting. Seeing the finish line is the
   * whole point of a 20-stage ladder.
   */
  function paintRoad(el: HTMLElement, current: number): void {
    const sig = `${current}|${Object.keys(save.stars)
      .sort()
      .map((k) => `${k}:${save.stars[k]}`)
      .join(',')}`;
    // syncHud runs every frame; the road only changes when the stage or a star does.
    if (el.dataset.sig === sig) return;
    if (el.childElementCount === 0) {
      for (let i = 1; i <= TOTAL_STAGES; i++) {
        const tick = document.createElement('i');
        tick.dataset.stage = String(i);
        el.appendChild(tick);
      }
    }
    for (const tick of Array.from(el.children) as HTMLElement[]) {
      const n = Number(tick.dataset.stage);
      const stars = starsOf(save, n);
      tick.className = '';
      if (stars > 0) tick.classList.add('done', `s${stars}`);
      if (n === current) tick.classList.add('now');
      if (n === TOTAL_STAGES) tick.classList.add('goal');
    }
    el.dataset.stage = String(current);
    el.dataset.sig = sig;
  }

  function missionLabel(m: Mission): string {
    if (m.kind === 'target' && m.color) return `${COLORS[m.color].name[lang]} ${t(lang, 'missionTarget')}`;
    if (m.kind === 'rescue') return t(lang, 'missionRescue');
    if (m.kind === 'clear') return t(lang, 'missionClear');
    return t(lang, 'missionPop');
  }

  function starString(stars: number): string {
    const filled = Math.max(0, Math.min(3, Math.floor(stars)));
    return '★'.repeat(filled) + '☆'.repeat(3 - filled);
  }

  function syncMission(): void {
    const m = game.mission;
    // A hand-loaded board without a mission hides the bar (test/hand-stage API only).
    $('missionBar').hidden = !m;
    if (!m) return;
    const progress = game.missionProgress();
    const icons: Record<Mission['kind'], string> = { target: '◎', pop: '●', rescue: '★', clear: '◍' };
    $('missionIcon').textContent = icons[m.kind];
    $('missionLabel').textContent = missionLabel(m);
    if (m.kind === 'rescue') {
      $('missionCount').textContent = progress.done ? '✓' : `${num(progress.have)} / ${num(progress.goal)}`;
    } else {
      $('missionCount').textContent = `${num(progress.have)} / ${num(progress.goal)}`;
    }
    const fill = $('missionFill');
    fill.style.width = `${Math.round(progress.ratio * 100)}%`;
    fill.classList.toggle('done', progress.done);
    $('missionStars').textContent = starString(starsOf(save, game.level));
  }

  function syncSoundUi(): void {
    $('soundIco').textContent = audio.sfxEnabled ? '♪' : '×';
    $('soundLabel').textContent = t(lang, audio.sfxEnabled ? 'sfxOn' : 'sfxOff');
    for (const id of ['btnSfx', 'btnSfxPause']) {
      const el = document.getElementById(id);
      if (el) el.classList.toggle('off', !audio.sfxEnabled);
    }
    for (const id of ['btnBgm', 'btnBgmPause']) {
      const el = document.getElementById(id);
      if (el) el.classList.toggle('off', !audio.bgmEnabled);
    }
  }

  function applyLang(): void {
    document.documentElement.lang = lang;
    applyStaticText(document, lang);
    $('btnLang').textContent = lang === 'ko' ? 'EN' : 'KO';
    $('btnLangPause').textContent = lang === 'ko' ? 'EN' : 'KO';
    document.title = `KOMI & MOMO ${t(lang, 'title')}`;
    syncSoundUi();
    renderMenuStats();
    syncMission();
  }

  function renderMenuStats(): void {
    $('menuBest').textContent = num(save.best);
    $('menuStars').textContent = num(totalStars(save));
    const cont = $<HTMLButtonElement>('btnContinue');
    cont.hidden = save.level <= 1;
    $('continueStage').textContent = `${t(lang, 'stage')} ${Math.min(save.level, TOTAL_STAGES)} / ${TOTAL_STAGES}`;
    paintRoad($('menuRoad'), Math.min(save.level, TOTAL_STAGES));
    $('roadCaption').textContent = t(lang, 'roadCaption');
  }

  function setLang(next: Lang): void {
    lang = next;
    save = { ...save, settings: { ...save.settings, lang } };
    persist();
    applyLang();
  }

  function showMenu(): void {
    screen = 'menu';
    paused = true;
    hideAll();
    document.body.classList.add('menu-open');
    menuEl.hidden = false;
    syncHud();
    renderMenuStats();
  }

  function startGame(stage: number, score = 0): void {
    audio.unlock();
    document.body.classList.remove('menu-open');
    game.score = score;
    game.startLevel(Math.min(TOTAL_STAGES, stage));
    screen = 'game';
    paused = false;
    pendingStars = 0;
    hideAll();
    syncHud();
    // First run teaches the controls; after that every stage opens with its mission.
    if (save.runs === 0) showToast(t(lang, 'tapHint'), 3000);
    else announceMission();
  }

  function announceMission(): void {
    const m = game.mission;
    if (!m) return;
    const name = stageSpec(game.level).name[lang];
    showToast(`${t(lang, 'stage')} ${game.level} · ${name} — ${missionLabel(m)}`, 2400);
  }

  function showPause(): void {
    if (screen !== 'game') return;
    screen = 'pause';
    paused = true;
    pauseEl.hidden = false;
    save = rememberLevel(save, game.score, game.level);
    persist();
    syncHud();
  }

  function resume(): void {
    if (screen !== 'pause') return;
    pauseEl.hidden = true;
    screen = 'game';
    paused = false;
    syncHud();
  }

  function showOver(reason: 'line' = 'line'): void {
    screen = 'over';
    paused = true;
    const isRecord = game.score > save.best;
    save = recordRun(save, game.score, game.level);
    persist();
    $('finalScore').textContent = num(game.score);
    $('finalStage').textContent = `${game.level} / ${TOTAL_STAGES}`;
    $('recordBadge').hidden = !isRecord;
    const why = $('overReason');
    why.hidden = true;
    why.textContent = reason === 'line' ? '' : '';
    hideAll();
    overEl.hidden = false;
    syncHud();
  }

  /**
   * The stage-clear panel.
   *
   * The stars are not just filled in — they are slammed down one after another
   * ("쾅! 쾅! 쾅!") with a burst ring, a shake and a thud, so a clear reads as a
   * reward instead of a form. Stage 20 turns the same panel into the ending.
   */
  function showClear(bonus: number, stars: number, final: boolean): void {
    screen = 'clear';
    paused = true;
    pendingStars = stars;
    save = recordStars(save, game.level, stars);
    save = rememberLevel(save, game.score, Math.min(TOTAL_STAGES, game.level + 1));
    persist();
    $('clearScore').textContent = num(game.score);
    $('clearBonus').textContent = `+${num(bonus)}`;
    $('clearStarTotal').textContent = final
      ? `${num(totalStars(save))} / ${TOTAL_STAGES * 3}`
      : num(totalStars(save));
    $('clearReward').textContent = `${t(lang, 'starReward')} +${starCharge(stars)}%`;
    $('clearReward').hidden = final;
    $('clearTitle').textContent = final ? t(lang, 'grandClear') : t(lang, 'stageClear');
    $('grandBadge').hidden = !final;
    $('clearBody').textContent = final ? t(lang, 'grandBody') : t(lang, 'stageClearBody');
    $('clearStageLine').textContent = `${t(lang, 'stage')} ${game.level} / ${TOTAL_STAGES} · ${stageSpec(game.level).name[lang]}`;
    $<HTMLButtonElement>('btnNextStage').textContent = final ? t(lang, 'playAgain') : t(lang, 'nextStage');
    clearEl.classList.toggle('grand', final);

    const starEls = Array.from(document.querySelectorAll<HTMLElement>('#clearStars span'));
    for (const el of starEls) {
      el.classList.remove('on', 'stamp');
      el.dataset.word = t(lang, 'stampWord');
    }
    hideAll();
    clearEl.hidden = false;
    syncHud();
    // The panel starts clean and each star lands on top of it, one beat apart.
    for (let i = 0; i < stars; i++) {
      window.setTimeout(() => {
        const el = starEls[i];
        if (!el) return;
        el.classList.add('on', 'stamp');
        clearEl.classList.remove('shake');
        void clearEl.offsetWidth;
        clearEl.classList.add('shake');
        audio.playStamp(i);
      }, 320 + i * 300);
    }
  }

  let toastTimer = 0;
  function showToast(text: string, ms = 1800): void {
    toastEl.textContent = text;
    toastEl.classList.add('show');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), ms);
  }

  /* ---------------------------------------------------------------- events */

  function handleEvents(): void {
    for (const ev of game.takeEvents()) {
      switch (ev.type) {
        case 'shoot':
          audio.playShoot();
          break;
        case 'wall':
          audio.playBounce();
          break;
        case 'pop': {
          for (const cell of ev.cells) {
            const c = game.centerOf(cell.row, cell.col);
            renderer.burst(c.x, c.y, tintColor(ev.color), 8, 0.9);
          }
          renderer.burst(ev.at.x, ev.at.y, '#ffe9c4', 12, 1.05);
          renderer.sparkle(ev.at.x, ev.at.y, '#fff2cf', 3 + Math.min(8, ev.cells.length), 1);
          renderer.popup(ev.at.x, ev.at.y - 8, `+${ev.points}`, '#ffe6a8', 34 + Math.min(16, ev.cells.length * 2));
          renderer.shake(3 + ev.cells.length * 0.8);
          renderer.celebrate(ev.combo >= 2 ? 2 : 1);
          if (ev.cells.length >= 6) renderer.banner(t(lang, 'superPop'), '#b6ffd8', 74);
          else if (ev.combo >= 5) renderer.banner(t(lang, 'fever'), '#ff74b8', 84);
          else if (ev.combo >= 3) renderer.banner(t(lang, 'great'), '#ffd479', 78);
          else if (ev.combo >= 2) renderer.banner(`${t(lang, 'combo')} x${ev.combo}`, '#9bf0ff', 62);
          audio.playPop(ev.combo, ev.cells.length);
          break;
        }
        case 'drop':
          renderer.popup(ev.at.x, ev.at.y, `+${ev.points}`, '#c8ffb0', 30);
          if (ev.count >= 3) {
            renderer.banner(t(lang, 'dropBonus'), '#c8ffb0', 68);
            renderer.celebrate(2);
          }
          audio.playDrop(ev.count);
          break;
        case 'bounce':
          renderer.popup(ev.at.x, ev.at.y - 30, `+${ev.points}`, '#ffe6a8', 24);
          renderer.burst(ev.at.x, ev.at.y, '#ffe6a8', 5, 0.7);
          audio.playFloor();
          break;
        case 'bomb': {
          for (const cell of ev.cells) {
            const c = game.centerOf(cell.row, cell.col);
            renderer.burst(c.x, c.y, '#ffb072', 7, 1);
          }
          renderer.burst(ev.at.x, ev.at.y, '#ffe1a8', 20, 1.5);
          renderer.sparkle(ev.at.x, ev.at.y, '#ffd6a4', 10, 1.4);
          renderer.popup(ev.at.x, ev.at.y - 10, `+${ev.points}`, '#ffcf94', 36);
          renderer.shake(16);
          renderer.flashScreen(0.22);
          renderer.celebrate(3);
          audio.playBomb();
          break;
        }
        case 'rainbow': {
          for (const cell of ev.cells) {
            const c = game.centerOf(cell.row, cell.col);
            renderer.burst(c.x, c.y, tintColor(ev.color), 7, 1);
          }
          renderer.burst(ev.at.x, ev.at.y, '#ffffff', 16, 1.3);
          renderer.sparkle(ev.at.x, ev.at.y, '#c8f6ff', 9, 1.3);
          renderer.popup(ev.at.x, ev.at.y - 10, `+${ev.points}`, '#c8f6ff', 34);
          renderer.shake(8);
          renderer.celebrate(3);
          audio.playSpecial();
          break;
        }
        case 'special':
          renderer.popup(game.launcherX, game.launcherY - 150, t(lang, 'specialReady'), '#ffe6a8', 26);
          renderer.shake(5);
          audio.playSpecial();
          showToast(ev.kind === 'bomb' ? t(lang, 'specialBomb') : t(lang, 'specialRainbow'), 1500);
          break;
        case 'treasure':
          renderer.burst(ev.at.x, ev.at.y, '#ffe08a', 18, 1.4);
          renderer.sparkle(ev.at.x, ev.at.y, '#ffe08a', 10, 1.3);
          renderer.popup(ev.at.x, ev.at.y - 12, t(lang, 'treasure'), '#ffe6a8', 30);
          renderer.celebrate(3);
          audio.playSpecial();
          break;
        case 'row':
          renderer.shake(11);
          renderer.flashScreen(0.16);
          audio.playRow();
          break;
        case 'miss':
          break;
        case 'clear':
          if (ev.final) audio.playGrand();
          else audio.playClear();
          renderer.flashScreen(0.4);
          renderer.celebrate(5);
          for (let i = 0; i < 18; i++) {
            renderer.burst(90 + Math.random() * 540, 160 + Math.random() * 420, tintColor(COLOR_ORDER[i % 6]), 6, 1.1);
          }
          for (let i = 0; i < 26; i++) {
            renderer.sparkle(90 + Math.random() * 540, 140 + Math.random() * 460, '#fff0c8', 1, 1.2);
          }
          showClear(ev.bonus, ev.stars ?? 1, ev.final);
          break;
        case 'over':
          audio.playGameOver();
          showOver(ev.reason ?? 'line');
          break;
        case 'swap':
          renderer.pulseSwap();
          audio.playUi();
          break;
      }
    }
    syncHud();
  }

  /* ----------------------------------------------------------------- input */

  function aimAt(clientX: number, clientY: number): void {
    const p = renderer.toWorld(clientX, clientY);
    const dx = p.x - game.launcherX;
    const dy = game.launcherY - p.y;
    if (dy < 24) {
      game.setAngle((dx >= 0 ? 1 : -1) * MAX_AIM_ANGLE * 0.9);
      return;
    }
    game.setAngle(Math.atan2(dx, dy));
  }

  function inSwapZone(clientX: number, clientY: number): boolean {
    const p = renderer.toWorld(clientX, clientY);
    const badge = { x: game.nextX - 76, y: game.launcherY };
    if (Math.hypot(p.x - badge.x, p.y - badge.y) < 46) return true;
    if (Math.hypot(p.x - game.nextX, p.y - game.launcherY) < 52) return true;
    return false;
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (screen !== 'game' || paused) return;
    audio.unlock();
    if (game.phase !== 'ready') return;
    if (inSwapZone(e.clientX, e.clientY)) {
      game.swap();
      handleEvents();
      return;
    }
    const p = renderer.toWorld(e.clientX, e.clientY);
    if (Math.hypot(p.x - game.launcherX, p.y - game.launcherY) < BUBBLE_HIT) {
      // A tap on the muzzle never fires: one tap waits, the second swaps.
      const now = performance.now();
      if (now - lastCannonTap < 340) {
        game.swap();
        handleEvents();
        lastCannonTap = 0;
      } else {
        lastCannonTap = now;
      }
      cannonHeld = true;
      return;
    }
    cannonHeld = false;
    aiming = true;
    canvas.setPointerCapture(e.pointerId);
    renderer.setAiming(true);
    aimAt(e.clientX, e.clientY);
  });

  canvas.addEventListener('pointermove', (e) => {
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

  const endAim = (e: PointerEvent): void => {
    if (cannonHeld) {
      cannonHeld = false;
      renderer.setAiming(false);
      return;
    }
    if (!aiming) return;
    aiming = false;
    renderer.setAiming(false);
    aimAt(e.clientX, e.clientY);
    if (game.phase === 'ready') game.fire();
  };
  canvas.addEventListener('pointerup', endAim);
  canvas.addEventListener('pointercancel', () => {
    aiming = false;
    cannonHeld = false;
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
        game.fire();
        e.preventDefault();
      } else if (e.key === 's' || e.key === 'S') {
        game.swap();
      }
    }
    if (e.key === 'Escape') {
      if (screen === 'game') showPause();
      else if (screen === 'pause') resume();
    }
  });

  /* ---------------------------------------------------------------- wiring */

  $('btnPlay').addEventListener('click', () => startGame(1));
  $('btnContinue').addEventListener('click', () => startGame(save.level));
  $('btnPause').addEventListener('click', () => showPause());
  $('btnResume').addEventListener('click', () => resume());
  $('btnPauseRestart').addEventListener('click', () => startGame(1));
  $('btnPauseMenu').addEventListener('click', () => showMenu());
  $('btnRestart').addEventListener('click', () => startGame(1));
  $('btnOverMenu').addEventListener('click', () => showMenu());
  $('btnNextStage').addEventListener('click', () => {
    if (game.isFinal) {
      startGame(1, 0);
      return;
    }
    game.nextLevel(starCharge(pendingStars));
    screen = 'game';
    paused = false;
    pendingStars = 0;
    hideAll();
    syncHud();
    announceMission();
  });
  $('btnClearMenu').addEventListener('click', () => showMenu());

  $('btnSfx').addEventListener('click', (e) => {
    e.stopPropagation();
    save = { ...save, settings: { ...save.settings, sfx: !audio.sfxEnabled } };
    audio.setSfx(!audio.sfxEnabled);
    persist();
    syncSoundUi();
  });
  $('btnBgm').addEventListener('click', (e) => {
    e.stopPropagation();
    save = { ...save, settings: { ...save.settings, bgm: !audio.bgmEnabled } };
    audio.setBgm(!audio.bgmEnabled);
    persist();
    syncSoundUi();
  });
  $('btnSound').addEventListener('click', () => {
    const on = !(audio.sfxEnabled || audio.bgmEnabled);
    audio.setSfx(on);
    audio.setBgm(on);
    save = { ...save, settings: { ...save.settings, sfx: on, bgm: on } };
    persist();
    syncSoundUi();
  });
  $('btnSfxPause').addEventListener('click', () => {
    save = { ...save, settings: { ...save.settings, sfx: !audio.sfxEnabled } };
    audio.setSfx(!audio.sfxEnabled);
    persist();
    syncSoundUi();
  });
  $('btnBgmPause').addEventListener('click', () => {
    save = { ...save, settings: { ...save.settings, bgm: !audio.bgmEnabled } };
    audio.setBgm(!audio.bgmEnabled);
    persist();
    syncSoundUi();
  });
  $('btnLang').addEventListener('click', () => setLang(lang === 'ko' ? 'en' : 'ko'));
  $('btnLangPause').addEventListener('click', () => setLang(lang === 'ko' ? 'en' : 'ko'));

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === 'game') showPause();
  });

  // Menu bubble strip
  const strip = $('bubbleStrip');
  for (const id of COLOR_ORDER) {
    const dot = document.createElement('span');
    dot.className = 'bubble-dot';
    dot.style.backgroundImage = `url("${spriteFor(id)}")`;
    strip.appendChild(dot);
  }

  // Keep the board the same shape as the device leaves for it.
  const field = $('field');
  const onResize = (): void => {
    game.setHeight(renderer.resize());
  };
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(onResize).observe(field);
  }
  window.addEventListener('orientationchange', () => window.setTimeout(onResize, 120));
  window.addEventListener('resize', onResize);
  onResize();

  applyLang();
  showMenu();
  syncHud();

  /* ----------------------------------------------------------------- loop */

  let last = performance.now();
  const frame = (now: number): void => {
    const dt = (now - last) / 1000;
    last = now;
    if (screen === 'game' && !paused) {
      game.update(dt);
      handleEvents();
    }
    renderer.render(game, dt, lang);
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
  if (typeof (window as unknown as { __kmb?: unknown }).__kmb === 'undefined') {
    (window as unknown as { __kmb?: unknown }).__kmb = { game, save: () => save, key: SAVE_KEY };
  }
}

function spriteFor(id: string): string {
  return `./assets/bubbles/${id}.webp`;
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
