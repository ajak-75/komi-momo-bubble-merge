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
import { applyStaticText, missionReason, missionUnit, t } from './i18n';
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
  /** While a clear is being announced the board is held still. */
  let pendingClear: ClearInfo | null = null;
  let clearBeatUntil = 0;

  /* --------------------------------------------------------------- screens */

  const menuEl = $('screenMenu');
  const pauseEl = $('screenPause');
  const overEl = $('screenOver');
  const clearEl = $('screenClear');
  const toastEl = $('toast');
  const bannerEl = $('missionBanner');

  function hideAll(): void {
    menuEl.hidden = true;
    pauseEl.hidden = true;
    overEl.hidden = true;
    clearEl.hidden = true;
  }

  function persist(): void {
    writeSave(localStorage, save);
  }

  /* ------------------------------------------------------------------ hud */

  function syncHud(): void {
    $('scoreValue').textContent = num(game.score);
    $('stageValue').textContent = String(game.level);
    $('stageMax').textContent = `/${TOTAL_STAGES}`;
    $('stageName').textContent = stageSpec(game.level).name[lang];
    $<HTMLButtonElement>('btnPause').disabled = screen !== 'game';
    syncWallet();
    syncMission();
  }

  /** Coins and charged bubbles, on the HUD and in the menu shop. */
  function syncWallet(): void {
    const coins = num(save.coins);
    $('coinValue').textContent = coins;
    $('bombCount').textContent = String(save.items.bomb);
    $('rainbowCount').textContent = String(save.items.rainbow);
    $('toolBomb').textContent = String(save.items.bomb);
    $('toolRainbow').textContent = String(save.items.rainbow);
    $('menuCoins').textContent = coins;
    $('menuStamps').textContent = num(save.stamps);
    $('menuBomb').textContent = String(save.items.bomb);
    $('menuRainbow').textContent = String(save.items.rainbow);
    const ready = screen === 'game' && !paused && game.phase === 'ready' && !game.currentSpecial;
    for (const [id, kind] of [
      ['btnBomb', 'bomb'],
      ['btnRainbow', 'rainbow'],
    ] as const) {
      const el = $<HTMLButtonElement>(id);
      el.disabled = !ready || save.items[kind] <= 0;
      el.classList.toggle('empty', save.items[kind] <= 0);
      el.classList.toggle('loaded', game.currentSpecial === kind);
    }
    $<HTMLButtonElement>('btnBuyBomb').disabled = save.coins < BOMB_PRICE;
    $<HTMLButtonElement>('btnBuyRainbow').disabled = save.coins < RAINBOW_PRICE;
  }

  /**
   * The twenty-tick road on the menu: cleared stages gold, the stage being
   * played lit, the rest waiting. Seeing the finish line is the whole point of
   * a 20-stage ladder.
   */
  function paintRoad(el: HTMLElement, current: number): void {
    const sig = `${current}|${Object.keys(save.stars)
      .sort()
      .map((k) => `${k}:${save.stars[k]}`)
      .join(',')}`;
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

  function syncMission(): void {
    const m = game.mission;
    // A hand-loaded board without a mission hides the bar (test/hand-stage API only).
    $('missionBar').hidden = !m;
    if (!m) return;
    const progress = game.missionProgress();
    const icons: Record<Mission['kind'], string> = { target: '◎', pop: '●', rescue: '★', clear: '◍' };
    $('missionIcon').textContent = icons[m.kind];
    $('missionLabel').textContent = missionLabel(m);
    $('missionCount').textContent = `${num(Math.min(progress.have, progress.goal))} / ${num(progress.goal)}`;
    const fill = $('missionFill');
    fill.style.width = `${Math.round(progress.ratio * 100)}%`;
    fill.classList.toggle('done', progress.done);
  }

  function syncSoundUi(): void {
    $('soundIco').textContent = audio.sfxEnabled ? '♪' : '×';
    $('soundLabel').textContent = t(lang, audio.sfxEnabled ? 'sfxOn' : 'sfxOff');
    for (const id of ['btnSfxPause']) {
      const el = document.getElementById(id);
      if (el) el.classList.toggle('off', !audio.sfxEnabled);
    }
    for (const id of ['btnBgmPause']) {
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
    syncHud();
  }

  function renderMenuStats(): void {
    $('menuBest').textContent = num(save.best);
    $('menuStars').textContent = num(totalStars(save));
    const cont = $<HTMLButtonElement>('btnContinue');
    cont.hidden = save.level <= 1;
    $('continueStage').textContent = `${t(lang, 'stage')} ${Math.min(save.level, TOTAL_STAGES)} / ${TOTAL_STAGES}`;
    paintRoad($('menuRoad'), Math.min(save.level, TOTAL_STAGES));
    $('roadCaption').textContent = t(lang, 'roadCaption');
    syncWallet();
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
    hideToast();
    pendingClear = null;
    bannerEl.hidden = true;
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
    pendingClear = null;
    bannerEl.hidden = true;
    hideAll();
    syncHud();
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
    hideToast();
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
    hideToast();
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

  /* --------------------------------------------------------- clear & reward */

  /**
   * Holds the board still for a beat and says *why* the stage ended.
   *
   * The reward is already in the save when this runs — the panel only shows what
   * was banked — so a refresh in that half second cannot eat a clear.
   */
  function announceClear(info: ClearInfo): void {
    screen = 'game';
    paused = true;
    pendingClear = info;
    clearBeatUntil = performance.now() + CLEAR_BEAT;
    $('missionBannerTitle').textContent = `${t(lang, 'missionComplete')}`;
    $('missionBannerBody').textContent = info.banner;
    bannerEl.hidden = false;
    bannerEl.classList.remove('show');
    void bannerEl.offsetWidth;
    bannerEl.classList.add('show');
    syncHud();
  }

  /** The reward as separate chips, so a narrow phone wraps between them. */
  function rewardChips(el: HTMLElement, reward: Reward): void {
    const parts = [`🪙 +${num(reward.coins)} ${t(lang, 'coinUnit')}`];
    if (reward.bomb > 0) parts.push(`💣 ${t(lang, 'bombName')} +${reward.bomb}`);
    if (reward.rainbow > 0) parts.push(`🌈 ${t(lang, 'rainbowName')} +${reward.rainbow}`);
    if (reward.stamps > 0) parts.push(`🎖 ${t(lang, 'stampName')} +${reward.stamps}`);
    el.textContent = '';
    for (const text of parts) {
      const chip = document.createElement('span');
      chip.className = 'rl-item';
      chip.textContent = text;
      el.appendChild(chip);
    }
  }

  /**
   * The stage-clear panel.
   *
   * The stars are not just filled in — they are slammed down one after another
   * ("쾅! 쾅! 쾅!") with a burst ring, a shake and a thud, so a clear reads as a
   * reward instead of a form. Stage 20 turns the same panel into the ending.
   */
  function showClear(info: ClearInfo): void {
    screen = 'clear';
    paused = true;
    hideToast();
    pendingStars = info.stars;
    bannerEl.hidden = true;
    const final = info.final;
    $('clearReasonText').textContent = info.reason;
    $('clearShotBonus').textContent =
      info.shotBonus > 0 ? `+${num(info.shotBonus)}` : `0`;
    $('clearScore').textContent = num(game.score);
    $('clearBonus').textContent = `+${num(info.bonus)}`;
    $('clearStarTotal').textContent = final
      ? `${num(totalStars(save))} / ${TOTAL_STAGES * 3}`
      : num(totalStars(save));
    rewardChips($('clearReward'), info.reward);
    $('clearGauge').textContent = final ? '' : `${t(lang, 'starReward')} +${starCharge(info.stars)}%`;
    $('clearGauge').hidden = final;
    $('clearTitle').textContent = final ? t(lang, 'grandClear') : t(lang, 'stageClear');
    $('grandBadge').hidden = !final;
    $('clearBody').textContent = final ? t(lang, 'grandBody') : t(lang, 'stageClearBody');
    $('clearStageLine').textContent = `${t(lang, 'stage')} ${info.level} / ${TOTAL_STAGES} · ${stageSpec(info.level).name[lang]}`;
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
    for (let i = 0; i < info.stars; i++) {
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

  /** A toast belongs to the board, not to a panel: close it with the board. */
  function hideToast(): void {
    window.clearTimeout(toastTimer);
    toastEl.classList.remove('show');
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
    syncHud();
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
    syncWallet();
    audio.playUi();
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
            renderer.burst(c.x, c.y, tintColor(ev.color), 5, 0.8);
          }
          if (ev.cells.length >= 5) {
            renderer.burst(ev.at.x, ev.at.y, '#ffe9c4', 8, 1);
            renderer.popup(ev.at.x, ev.at.y - 8, `+${ev.points}`, '#ffe6a8', 30);
          }
          renderer.shake(1.4);
          renderer.celebrate(ev.cells.length >= 5 ? 2 : 1);
          if (ev.cells.length >= 8) renderer.banner(t(lang, 'superPop'), '#b6ffd8', 58);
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
          break;
        case 'bomb': {
          for (const cell of ev.cells) {
            const c = game.centerOf(cell.row, cell.col);
            renderer.burst(c.x, c.y, '#ffb072', 4, 0.9);
          }
          renderer.burst(ev.at.x, ev.at.y, '#ffe1a8', 14, 1.3);
          renderer.popup(ev.at.x, ev.at.y - 10, `+${ev.points}`, '#ffcf94', 32);
          renderer.shake(9);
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
          renderer.popup(ev.at.x, ev.at.y - 10, `+${ev.points}`, '#c8f6ff', 30);
          renderer.shake(5);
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
          renderer.pulseSwap();
          audio.playUi();
          showToast(t(lang, 'itemLoaded'), 1400);
          break;
        case 'treasure':
          renderer.burst(ev.at.x, ev.at.y, '#ffe08a', 12, 1.2);
          renderer.sparkle(ev.at.x, ev.at.y, '#ffe08a', 6, 1.1);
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
          renderer.shake(6);
          audio.playRow();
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
      } else if (e.key === 'b' || e.key === 'B') {
        useItem('bomb');
      } else if (e.key === 'r' || e.key === 'R') {
        useItem('rainbow');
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
  $('btnPauseRestart').addEventListener('click', () => startGame(game.level));
  $('btnPauseMenu').addEventListener('click', () => showMenu());
  $('btnRestart').addEventListener('click', () => startGame(game.level));
  $('btnOverMenu').addEventListener('click', () => showMenu());
  $('btnBomb').addEventListener('click', () => useItem('bomb'));
  $('btnRainbow').addEventListener('click', () => useItem('rainbow'));
  $('btnBuyBomb').addEventListener('click', () => buyItem('bomb'));
  $('btnBuyRainbow').addEventListener('click', () => buyItem('rainbow'));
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
    if (document.hidden && screen === 'game' && !pendingClear) showPause();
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
