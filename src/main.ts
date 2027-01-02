import { openEarlyGl, startStoneBake, stoneBakeSettled, stoneSizeFor, takeEarlyGl } from './render3d/early';
import { prefetchTitleModels } from './render3d/modelFiles';
import './style.css';
import './ui.css';
import './menus.css';

import { CombatAudioSynth } from './audio/synth';
import { WEAPON_LIST } from './data/weapons';
import { GameController } from './engine/gameController';
import { loadSettings } from './engine/storage';
import { GamepadInput, PadFrame, rumble } from './input/gamepad';
import { navigateMenu } from './input/menuNav';
import type { AimTarget, GameRenderer } from './render/gameRenderer';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  CombatEvent,
  GamePhase,
  GameSettings,
  InputState,
  RenderSnapshot,
  WeaponId,
} from './types';
import { icon } from './ui/icons';
import { UIOverlays } from './ui/overlays';

const PARRY_LOCK_RANGE = 135;
const ENEMY_LOCK_RANGE = 360;

/** Requested straight away, so the 3D chunk downloads while the rest of the page starts up. */
const wants3D = new URLSearchParams(window.location.search).get('renderer') !== '2d';
const renderer3D = wants3D ? import('./render3d/renderer3d') : null;
renderer3D?.catch(() => undefined);
if (wants3D) {
  // Said up front, so the title is laid out for the 3D stage before the renderer exists
  document.documentElement.dataset.render = '3d';
  prefetchTitleModels();
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  startStoneBake(stoneSizeFor(loadSettings().quality, coarse));
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/** How far the 3D stage has got; the start button shows it as a thin bar along its lower edge. */
function setStageProgress(done: number): void {
  document.documentElement.style.setProperty('--stage-progress', String(done));
}

/** Matches the loading screen's fade in index.html. */
const BOOT_FADE_MS = 240;

const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

/** The Canvas 2D renderer is a second copy of every effect, so it is only fetched when it is needed. */
async function createFallback(canvas: HTMLCanvasElement): Promise<GameRenderer> {
  const { ArenaRenderer } = await import('./render/renderer');
  return new ArenaRenderer(canvas);
}

/** Stands in for the moment between losing the GPU and the 2D renderer arriving. */
const idleRenderer: GameRenderer = {
  resize: () => undefined,
  clientToArena: () => ({ x: ARENA_WIDTH / 2, y: ARENA_HEIGHT / 2 }),
  setSettings: () => undefined,
  setMobileMode: () => undefined,
  setAutoAimTarget: () => undefined,
  setPointerArenaPos: () => undefined,
  ingestEvents: () => undefined,
  resetEffects: () => undefined,
  render: () => undefined,
  destroy: () => undefined,
};

/** Prefers the WebGL 2 renderer and falls back to Canvas 2D when it is unavailable. */
async function createRenderer(
  canvas: HTMLCanvasElement,
  settings: GameSettings,
  mobile: boolean,
  snapshot: RenderSnapshot,
  onLost: () => void,
): Promise<GameRenderer> {
  const requested = new URLSearchParams(window.location.search).get('renderer');
  if (renderer3D) {
    try {
      const { Renderer3D, preloadHero } = await renderer3D;
      // Unpacks the hero's model while the stone textures finish baking
      preloadHero();
      await stoneBakeSettled();
      setStageProgress(0.2);
      // Let the progress bar move before building the scene holds this thread
      await new Promise((resolve) => setTimeout(resolve, 30));
      const renderer = new Renderer3D(canvas, { settings, mobile, force: requested === '3d', onLost, gl: takeEarlyGl() });
      renderer.resize();
      setStageProgress(0.45);
      await renderer.warmUp(snapshot, setStageProgress);
      return renderer;
    } catch (err) {
      console.info('3D renderer unavailable, using Canvas 2D:', err);
    }
  }
  document.documentElement.dataset.render = '2d';
  return createFallback(canvas);
}

/** Waits briefly for the lettering, so neither the title nor the canvas labels swap typeface in view. */
async function loadFonts(): Promise<void> {
  if (!document.fonts?.load) return;
  const faces = ["900 1em 'Ember Serif'", "1em 'Ember Brush'", "900 1em 'Ember Num'"];
  const loading = Promise.all(faces.map((face) => document.fonts.load(face, '血月0'))).catch(() => undefined);
  await Promise.race([loading, new Promise((resolve) => setTimeout(resolve, 2500))]);
}

/** Every look the touch pad can take during a fight, one row per throwaway copy of it. */
const TOUCH_LOOKS: Record<string, string>[] = [
  { '.touch-btn': 'pressed', '.touch-joystick-zone': 'active' },
  { '.touch-btn-attack': 'parry-window', '.touch-btn-dash': 'cooldown', '.touch-btn-burrow': 'burrowing', '.touch-btn-ult': 'ready' },
  { '.touch-btn-attack': 'parry-window pressed', '.touch-btn-burrow': 'cooldown', '.touch-btn-ult': 'ready pressed' },
];

function touchPadCopies(touch: HTMLElement): HTMLElement[] {
  return TOUCH_LOOKS.map((look) => {
    const copy = touch.cloneNode(true) as HTMLElement;
    [copy, ...copy.querySelectorAll('[id]')].forEach((e) => e.removeAttribute('id'));
    copy.setAttribute('aria-hidden', 'true');
    copy.style.setProperty('--cd-progress', '0.4');
    copy.style.setProperty('--ult-progress', '0.6');
    for (const [part, state] of Object.entries(look)) {
      copy.querySelectorAll(part).forEach((e) => e.classList.add(...state.split(' ')));
    }
    const label = copy.querySelector('.touch-btn-attack.parry-window .touch-btn-main');
    if (label) label.textContent = '弹反!';
    copy.querySelectorAll('.touch-btn-ult.ready .touch-btn-sub').forEach((e) => (e.textContent = '就绪'));
    touch.after(copy);
    return copy;
  });
}

/**
 * Paints the combat HUD once, too faint to see, while the title menu is up. The browser compiles
 * its own shaders for the gradients and glows on first use, which used to freeze the start of the
 * first fight.
 */
function paintCombatUi(mobile: boolean): () => void {
  const hidden = ['combat-hud', ...(mobile ? ['touch-controls'] : [])]
    .map((id) => document.getElementById(id))
    .filter((e): e is HTMLElement => !!e)
    .flatMap((e) => [e, ...e.querySelectorAll<HTMLElement>('[hidden]')])
    .filter((e) => e.hidden);
  const touch = document.getElementById('touch-controls');
  const banner = document.getElementById('hud-banner-text');
  if (banner) banner.textContent = '第一幕 · 烬铁地窟';
  hidden.forEach((e) => (e.hidden = false));
  const faint = [document.getElementById('combat-hud'), touch, document.getElementById('overlay-draft')].filter((e): e is HTMLElement => !!e);
  touch?.classList.toggle('enabled-for-play', mobile);
  const copies = touch && mobile ? touchPadCopies(touch) : [];
  // Drawn, so the browser prepares it, yet nothing of it shows through the menu or takes a click
  const veil = (e: HTMLElement, on: boolean): void => {
    e.style.opacity = on ? '0.004' : '';
    e.style.pointerEvents = on ? 'none' : '';
  };
  [...faint, ...copies].forEach((e) => veil(e, true));
  // One card per frame style, so the first draft can deal its hand without a pause
  const draft = document.getElementById('overlay-draft');
  const hand = document.getElementById('draft-cards');
  if (draft && hand) {
    draft.hidden = false;
    hand.classList.add('deal');
    hand.innerHTML = ['common', 'rare', 'epic']
      .map(
        (rarity, i) =>
          `<div class="tarot rarity-${rarity}" style="--card-accent: #ff6b1a; --i: ${i}"><span class="tarot-rarity">稀有</span><span class="tarot-art"><svg class="tarot-sigil" viewBox="0 0 120 120"><circle cx="60" cy="60" r="54"/></svg>${icon('flame')}</span><span class="tarot-copy"><strong class="tarot-name">神佑</strong><span class="tarot-desc">神佑</span></span></div>`,
      )
      .join('');
  }
  return () => {
    if (draft && hand) {
      draft.hidden = true;
      hand.classList.remove('deal');
      hand.replaceChildren();
    }
    copies.forEach((e) => e.remove());
    hidden.forEach((e) => (e.hidden = true));
    faint.forEach((e) => veil(e, false));
    touch?.classList.remove('enabled-for-play');
  };
}

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  if (!canvas) {
    throw new Error('Missing #game-canvas element');
  }

  const controller = new GameController();
  const initialSettings = controller.getSettings();
  const coarsePointer = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  await loadFonts();
  // The title menu does not need the 3D stage, so the stage is built behind it: the menu appears
  // as soon as the page itself is ready, and the scene fades in when its shaders are compiled.
  let renderer: GameRenderer = idleRenderer;
  let stageReady = false;
  let stageLost = false;
  let queuedRun: (() => void) | null = null;
  let queuedLabel: { btn: HTMLElement; html: string } | null = null;
  document.documentElement.dataset.stage = 'loading';
  setStageProgress(0.08);
  const buildStage = (): Promise<GameRenderer> =>
    createRenderer(canvas, initialSettings, coarsePointer, controller.getSnapshot(), () => {
      // The GPU context was lost: carry on in 2D rather than freezing the run
      stageLost = true;
      renderer.destroy();
      document.documentElement.dataset.render = '2d';
      renderer = idleRenderer;
      void createFallback(canvas).then((flat) => {
        renderer = flat;
        renderer.setSettings(controller.getSettings());
        renderer.setMobileMode(isMobileMode);
        renderer.resize();
      });
    });

  /** Starts a run now, or as soon as the stage exists when the player is quicker than the loading. */
  const enterRun = (go: () => void, buttonId = 'btn-start-run'): void => {
    if (stageReady) {
      go();
      return;
    }
    queuedRun = go;
    document.documentElement.dataset.stage = 'queued';
    // The pressed button says what is happening until the run begins
    if (queuedLabel) queuedLabel.btn.innerHTML = queuedLabel.html;
    const btn = document.getElementById(buttonId);
    queuedLabel = btn ? { btn, html: btn.innerHTML } : null;
    if (btn) btn.textContent = '地牢开启中';
  };

  const audio = new CombatAudioSynth(initialSettings);
  document.documentElement.dataset.touchLayout = initialSettings.touchLayout ?? 'arc';

  // Prevent browser context menu on canvas and touch controls so Right-Click / Long-Press stays razor-clean
  const preventContextMenu = (e: Event): void => {
    e.preventDefault();
  };
  canvas.addEventListener('contextmenu', preventContextMenu);
  const touchControlsEl = document.getElementById('touch-controls');
  touchControlsEl?.addEventListener('contextmenu', preventContextMenu);

  // ==================== MOBILE / TOUCH MODE DETECTION ====================
  let touchLocked = false;
  let isMobileMode = false;
  let lastInputWasMouse = false;
  let hasMouseMovedInCombat = false;
  let usingPad = false;
  const setUsingPad = (on: boolean): void => {
    if (on === usingPad) return;
    usingPad = on;
    document.documentElement.dataset.input = on ? 'gamepad' : 'default';
  };

  const detectMobileMode = (): boolean => {
    if (touchLocked) return true;
    const coarse =
      typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    // A touch-capable laptop still has a fine primary pointer, so touch points alone do not count
    const smallTouch = (navigator.maxTouchPoints ?? 0) > 0 && window.innerWidth <= 860;
    return coarse || smallTouch;
  };

  let overlays: UIOverlays;

  const syncMobileMode = (force = false): void => {
    const next = detectMobileMode();
    if (!force && next === isMobileMode) return;
    isMobileMode = next;
    document.documentElement.dataset.touch = isMobileMode ? 'true' : 'false';
    renderer.setMobileMode(isMobileMode);
    overlays.setMobileMode(isMobileMode);
    if (isMobileMode) {
      renderer.setPointerArenaPos(null);
      canvas.classList.remove('hide-cursor');
    } else {
      renderer.setAutoAimTarget(null);
    }
  };

  const triggerHaptics = (events: CombatEvent[]): void => {
    if (usingPad) {
      for (const ev of events) {
        if (ev.type === 'player_hit') rumble(0.8, 0.4, 160);
        else if (ev.type === 'parry') rumble(0.5, 0.9, 110);
        else if (ev.type === 'ultimate' || ev.type === 'burrow_erupt') rumble(0.9, 0.6, 200);
        else if (ev.type === 'crit') rumble(0.2, 0.5, 60);
      }
    }
    if (!isMobileMode || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
      return;
    }
    let pulseMs = 0;
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.type === 'player_hit') {
        pulseMs = Math.max(pulseMs, 30);
      } else if (ev.type === 'parry') {
        pulseMs = Math.max(pulseMs, 18);
      } else if (ev.type === 'crit') {
        pulseMs = Math.max(pulseMs, 12);
      }
    }
    if (pulseMs > 0) {
      try {
        navigator.vibrate(pulseMs);
      } catch {
        // Ignore vibrate rejections in restricted browser contexts
      }
    }
  };

  const flushImmediateEvents = (): void => {
    const events = controller.drainEvents();
    const snap = controller.getSnapshot();
    if (events.length > 0) {
      renderer.ingestEvents(events, snap);
      audio.handleEvents(events);
      triggerHaptics(events);
    }
    audio.syncBgmWithSnapshot(snap);
  };

  let clearTransientInputs: () => void = () => {};
  let lastObservedPhase: GamePhase = controller.getSnapshot().phase;

  const handlePhaseChange = (nextPhase: GamePhase): void => {
    if (nextPhase !== lastObservedPhase) {
      if (nextPhase !== 'playing') {
        clearTransientInputs();
        renderer.setAutoAimTarget(null);
        renderer.setPointerArenaPos(null);
        canvas.classList.remove('hide-cursor');
      }
      if (nextPhase === 'draft') audio.playCardDeal();
      lastObservedPhase = nextPhase;
    }
  };

  const syncAll = (resetFx = false): void => {
    if (resetFx) {
      renderer.resetEffects();
    }
    flushImmediateEvents();
    const ui = controller.getUIState();
    handlePhaseChange(ui.phase);
    overlays.sync(ui);
  };

  const unlockAudioOnce = (): void => {
    audio.unlock();
    audio.syncBgmWithSnapshot(controller.getSnapshot());
  };

  window.addEventListener('pointerdown', unlockAudioOnce, { once: true, passive: true });
  window.addEventListener('keydown', unlockAudioOnce, { once: true, passive: true });
  window.addEventListener('touchstart', unlockAudioOnce, { once: true, passive: true });

  // Subtle hover micro-tick for desktop interactive buttons & cards
  document.addEventListener(
    'pointerover',
    (e) => {
      if (e.pointerType !== 'mouse') return;
      const target = e.target as HTMLElement | null;
      const interactive = target?.closest<HTMLElement>(
        '.btn:not(:disabled), .weapon-card, .tarot, .shop-offer-card:not(:disabled), .door-choice-btn',
      );
      if (interactive && !interactive.contains(e.relatedTarget as Node | null)) {
        if (interactive.classList.contains('tarot')) audio.playCardFlip();
        else audio.playUiHover();
      }
    },
    { passive: true },
  );

  overlays = new UIOverlays({
    onSelectWeapon: (weaponId: WeaponId) => {
      unlockAudioOnce();
      audio.playUiClick();
      controller.selectWeapon(weaponId);
      syncAll();
    },
    onStartRun: () => {
      unlockAudioOnce();
      audio.playUiClick();
      enterRun(() => {
        hasMouseMovedInCombat = false;
        controller.startNewRun();
        syncAll(true);
      });
    },
    onContinueRun: () => {
      unlockAudioOnce();
      audio.playUiClick();
      enterRun(() => {
        hasMouseMovedInCombat = false;
        if (!controller.resumeSavedRun()) controller.startNewRun();
        syncAll(true);
      }, 'btn-continue-run');
    },
    onPickDraft: (optionId: string) => {
      unlockAudioOnce();
      controller.pickDraftOption(optionId);
      syncAll();
    },
    onRerollDraft: () => {
      unlockAudioOnce();
      audio.playUiClick();
      controller.rerollDraft();
      syncAll();
    },
    onBuyShopOffer: (offerId: string) => {
      unlockAudioOnce();
      audio.playUiClick();
      controller.buyShopOffer(offerId);
      syncAll();
    },
    onRerollShop: () => {
      unlockAudioOnce();
      audio.playUiClick();
      controller.rerollShop();
      syncAll();
    },
    onLeaveShop: () => {
      unlockAudioOnce();
      audio.playUiClick();
      controller.leaveShop();
      syncAll(true);
    },
    onChooseDoor: (side: 'left' | 'right') => {
      unlockAudioOnce();
      controller.chooseDoor(side);
      syncAll();
    },
    onTogglePause: () => {
      unlockAudioOnce();
      audio.playUiClick();
      controller.togglePause();
      syncAll();
    },
    onResumeGame: () => {
      unlockAudioOnce();
      audio.playUiClick();
      controller.setPaused(false);
      syncAll();
    },
    onRestartRun: () => {
      unlockAudioOnce();
      audio.playUiClick();
      hasMouseMovedInCombat = false;
      controller.startNewRun();
      syncAll(true);
    },
    onReturnTitle: () => {
      unlockAudioOnce();
      audio.playUiClick();
      hasMouseMovedInCombat = false;
      controller.returnToTitle();
      syncAll(true);
    },
    onEnterEndless: () => {
      unlockAudioOnce();
      audio.playUiClick();
      controller.continueEndless();
      syncAll(true);
    },
    onUpdateSettings: (partial: Partial<GameSettings>) => {
      unlockAudioOnce();
      const state = controller.updateSettings(partial);
      audio.applySettings(state.settings);
      renderer.setSettings(state.settings);
      document.documentElement.dataset.touchLayout = state.settings.touchLayout ?? 'arc';
      overlays.sync(state);
    },
    onToggleMute: () => {
      unlockAudioOnce();
      const cur = controller.getSettings();
      const state = controller.updateSettings({ muted: !cur.muted });
      audio.applySettings(state.settings);
      overlays.sync(state);
    },
    onDismissOnboarding: () => {
      unlockAudioOnce();
      audio.playUiClick();
      controller.dismissOnboarding();
      syncAll();
    },
    onResetProgress: () => {
      unlockAudioOnce();
      audio.playUiClick();
      hasMouseMovedInCombat = false;
      const state = controller.resetAllProgress();
      audio.applySettings(state.settings);
      renderer.setSettings(state.settings);
      renderer.resetEffects();
      document.documentElement.dataset.touchLayout = state.settings.touchLayout ?? 'arc';
      handlePhaseChange(state.phase);
      overlays.sync(state);
    },
    onSetMoonTier: (tier: number) => {
      overlays.sync(controller.setMoonTier(tier));
    },
    onBuyUpgrade: (id: string) => {
      const before = controller.getMeta().ash;
      const state = controller.buyUpgrade(id);
      if (state.meta.ash < before) audio.playBoonPick();
      overlays.sync(state);
    },
    onOnboardingStepDone: () => {
      audio.playChecklistTick();
    },
  });

  // Initialize mobile detection after overlays & renderer exist
  syncMobileMode(true);

  window.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'touch') {
        lastInputWasMouse = false;
        if (!touchLocked) {
          touchLocked = true;
          syncMobileMode();
        }
      }
    },
    { passive: true, capture: true },
  );

  const handleViewportChange = (): void => {
    syncMobileMode();
    renderer.resize();
  };
  window.addEventListener('resize', handleViewportChange, { passive: true });
  window.addEventListener('orientationchange', handleViewportChange, { passive: true });

  // ==================== INPUT STATE ====================
  const pressedKeys = new Set<string>();

  /** Where the mouse is on screen; the camera moves under it, so the target is worked out every frame. */
  let mouseClient: { x: number; y: number } | null = null;
  let useAimVector = false;
  let aimVecX = 0;
  let aimVecY = -1;

  let mouseAttackHeld = false;
  let mouseBurrowHeld = false;
  let keyAttackHeld = false;
  let keyBurrowHeld = false;
  let touchAttackHeld = false;
  let touchBurrowHeld = false;

  let attackJustPressed = false;
  let dashJustPressed = false;
  let burrowJustPressed = false;
  let ultJustPressed = false;

  // Touch Virtual Joystick State (independent pointerId + responsive floating origin)
  const joyZone = document.getElementById('touch-joystick-zone');
  const joyBase = document.getElementById('touch-joystick-base');
  const joyKnob = document.getElementById('touch-joystick-knob');
  const touchBtnAttack = document.getElementById('touch-btn-attack');
  const touchAttackLabel = document.getElementById('touch-attack-label');
  const touchAttackSub = document.getElementById('touch-attack-sub');
  const touchBtnDash = document.getElementById('touch-btn-dash');
  const touchBtnBurrow = document.getElementById('touch-btn-burrow');
  const touchBtnUlt = document.getElementById('touch-btn-ult');

  let parryWindowCueActive = false;
  const setParryWindowCue = (active: boolean): void => {
    if (active === parryWindowCueActive) return;
    parryWindowCueActive = active;
    touchBtnAttack?.classList.toggle('parry-window', active);
    if (touchAttackLabel) {
      touchAttackLabel.textContent = active ? '弹反!' : '斩 / 弹反';
    }
    if (touchAttackSub) {
      touchAttackSub.textContent = active ? 'PARRY' : '连击';
    }
  };

  let joyPointerId: number | null = null;
  let joyOriginX = 0;
  let joyOriginY = 0;
  let joyMaxR = 44;
  let joyX = 0;
  let joyY = 0;

  const touchButtonResetters: Array<() => void> = [];

  const resetJoystick = (): void => {
    joyPointerId = null;
    joyX = 0;
    joyY = 0;
    joyZone?.classList.remove('active');
    if (joyBase) {
      joyBase.style.transform = '';
    }
    if (joyKnob) {
      joyKnob.style.transform = 'translate3d(0px, 0px, 0)';
    }
  };

  clearTransientInputs = (): void => {
    pressedKeys.clear();
    mouseAttackHeld = false;
    mouseBurrowHeld = false;
    keyAttackHeld = false;
    keyBurrowHeld = false;
    touchAttackHeld = false;
    touchBurrowHeld = false;
    attackJustPressed = false;
    dashJustPressed = false;
    burrowJustPressed = false;
    ultJustPressed = false;
    setParryWindowCue(false);
    resetJoystick();
    for (let i = 0; i < touchButtonResetters.length; i++) {
      touchButtonResetters[i]();
    }
  };

  window.addEventListener('blur', clearTransientInputs);
  document.addEventListener('visibilitychange', () => {
    audio.setBackground(document.hidden);
    if (!document.hidden) return;
    clearTransientInputs();
    if (controller.getSnapshot().phase === 'playing' && !overlays.isDialogOpen()) {
      controller.setPaused(true);
      syncAll();
    }
  });

  // Mouse aiming & attack/burrow clicks on canvas
  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse' || (e.movementX === 0 && e.movementY === 0)) return;
      lastInputWasMouse = true;
      setUsingPad(false);
      if (touchLocked) {
        // Back on the mouse after touching the screen of a hybrid laptop
        touchLocked = false;
        syncMobileMode();
      }
      mouseClient = { x: e.clientX, y: e.clientY };
      useAimVector = false;
      if (controller.getSnapshot().phase === 'playing') {
        hasMouseMovedInCombat = true;
      }
    },
    { passive: true },
  );

  canvas.addEventListener('pointerleave', () => {
    renderer.setPointerArenaPos(null);
    canvas.classList.remove('hide-cursor');
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') return;
    if (controller.getUIState().phase !== 'playing' || overlays.isDialogOpen()) return;
    unlockAudioOnce();
    lastInputWasMouse = true;
    hasMouseMovedInCombat = true;

    mouseClient = { x: e.clientX, y: e.clientY };
    useAimVector = false;

    if (e.button === 0) {
      mouseAttackHeld = true;
      attackJustPressed = true;
    } else if (e.button === 2) {
      e.preventDefault();
      mouseBurrowHeld = true;
      burrowJustPressed = true;
    }
  });

  window.addEventListener('pointerup', (e) => {
    if (e.pointerType !== 'mouse') return;
    if (e.button === 0) mouseAttackHeld = false;
    if (e.button === 2) mouseBurrowHeld = false;
  });

  const leaveShop = (): void => document.getElementById('btn-shop-leave')?.click();

  // Keyboard Controls
  window.addEventListener('keydown', (e) => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
    ) {
      return;
    }

    const code = e.code;
    setUsingPad(false);

    // Native <dialog> handles Escape itself; never conflict
    if (overlays.isDialogOpen()) {
      return;
    }

    const ui = controller.getUIState();

    if (code === 'Escape' && !e.repeat && ui.phase === 'shop') {
      e.preventDefault();
      leaveShop();
      return;
    }

    // Pause toggle via Esc or P
    if (code === 'Escape' || (!e.repeat && code === 'KeyP')) {
      if (ui.phase === 'playing' || ui.phase === 'paused') {
        e.preventDefault();
        audio.playUiClick();
        controller.togglePause();
        syncAll();
      }
      return;
    }

    // Quick-Restart via R from Pause, Victory, or Game Over
    if (!e.repeat && code === 'KeyR' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (ui.phase === 'paused' || ui.phase === 'victory' || ui.phase === 'game_over') {
        e.preventDefault();
        overlays.requestRestart();
        return;
      }
    }

    // Title Screen Keyboard Navigation (1/2/3, Left/Right, Enter to Start)
    if (ui.phase === 'title') {
      if (!e.repeat && (code === 'Digit1' || code === 'Digit2' || code === 'Digit3')) {
        const idx = code === 'Digit1' ? 0 : code === 'Digit2' ? 1 : 2;
        const w = WEAPON_LIST[idx];
        if (w) {
          e.preventDefault();
          unlockAudioOnce();
          audio.playUiClick();
          controller.selectWeapon(w.id);
          syncAll();
        }
        return;
      }
      if (!e.repeat && (code === 'ArrowLeft' || code === 'ArrowRight')) {
        e.preventDefault();
        unlockAudioOnce();
        audio.playUiClick();
        const curIdx = Math.max(
          0,
          WEAPON_LIST.findIndex((w) => w.id === ui.selectedWeapon),
        );
        const delta = code === 'ArrowRight' ? 1 : -1;
        const nextWeapon = WEAPON_LIST[(curIdx + delta + WEAPON_LIST.length) % WEAPON_LIST.length];
        controller.selectWeapon(nextWeapon.id);
        syncAll();
        return;
      }
      if (!e.repeat && code === 'Enter') {
        const isOtherBtn =
          target?.tagName === 'BUTTON' &&
          !target.classList.contains('weapon-card') &&
          target.id !== 'btn-start-run';
        if (!isOtherBtn) {
          e.preventDefault();
          unlockAudioOnce();
          audio.playUiClick();
          // Enter resumes an unfinished run; only the button can replace it
          if (target?.id === 'btn-start-run') overlays.requestNewRun();
          else {
            enterRun(() => {
              hasMouseMovedInCombat = false;
              if (!controller.resumeSavedRun()) controller.startNewRun();
              syncAll(true);
            }, document.getElementById('btn-continue-run')?.hidden === false ? 'btn-continue-run' : 'btn-start-run');
          }
        }
        return;
      }
      return;
    }

    // Draft Screen Arrow & Number Navigation (1/2/3, Left/Right)
    if (ui.phase === 'draft') {
      if (!e.repeat && (code === 'Digit1' || code === 'Digit2' || code === 'Digit3')) {
        const idx = code === 'Digit1' ? 0 : code === 'Digit2' ? 1 : 2;
        e.preventDefault();
        overlays.pickDraftByIndex(idx);
        return;
      }
      if (!e.repeat && (code === 'ArrowLeft' || code === 'ArrowRight')) {
        e.preventDefault();
        overlays.moveDraftFocus(code === 'ArrowRight' ? 1 : -1);
        return;
      }
      return;
    }

    // Twin Doors Quick-Pick (1/2)
    if (!e.repeat && (code === 'Digit1' || code === 'Digit2')) {
      const idx = code === 'Digit1' ? 0 : 1;
      if (ui.phase === 'playing' && ui.roomCleared && ui.doors.length > 0) {
        e.preventDefault();
        controller.chooseDoor(idx === 0 ? 'left' : 'right');
        syncAll();
        return;
      }
    }

    if (ui.phase !== 'playing') {
      return;
    }

    if (
      code === 'Space' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    pressedKeys.add(code);

    if (code === 'KeyJ') {
      keyAttackHeld = true;
      if (!e.repeat) attackJustPressed = true;
    } else if (code === 'KeyK') {
      keyBurrowHeld = true;
      if (!e.repeat) burrowJustPressed = true;
    } else if (code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight') {
      if (!e.repeat) dashJustPressed = true;
    } else if (code === 'KeyQ') {
      if (!e.repeat) ultJustPressed = true;
    }
  });

  window.addEventListener('keyup', (e) => {
    const code = e.code;
    pressedKeys.delete(code);
    if (code === 'KeyJ') keyAttackHeld = false;
    if (code === 'KeyK') keyBurrowHeld = false;
  });

  // ==================== TOUCH TWIN-STICK CONTROLS ====================
  const updateJoystickFromEvent = (clientX: number, clientY: number): void => {
    if (!joyKnob) return;
    const dx = clientX - joyOriginX;
    const dy = clientY - joyOriginY;
    const dist = Math.hypot(dx, dy);
    const clampedDist = Math.min(dist, joyMaxR);
    const nx = dist > 0.001 ? dx / dist : 0;
    const ny = dist > 0.001 ? dy / dist : 0;

    const mag = clampedDist / joyMaxR;
    if (mag < 0.12) {
      joyX = 0;
      joyY = 0;
    } else {
      joyX = nx * mag;
      joyY = ny * mag;
      aimVecX = nx;
      aimVecY = ny;
      useAimVector = true;
    }

    joyKnob.style.transform = `translate3d(${(nx * clampedDist).toFixed(1)}px, ${(ny * clampedDist).toFixed(1)}px, 0)`;
  };

  if (joyZone && joyKnob) {
    joyZone.addEventListener('pointerdown', (e) => {
      if (joyPointerId !== null) return;
      e.preventDefault();
      unlockAudioOnce();
      lastInputWasMouse = false;
      if (e.pointerType === 'touch' && !touchLocked) {
        touchLocked = true;
        syncMobileMode();
      }

      joyPointerId = e.pointerId;
      joyZone.classList.add('active');
      try {
        joyZone.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic pointer events may not support capture
      }

      const zoneRect = joyZone.getBoundingClientRect();
      const zoneCx = zoneRect.left + zoneRect.width * 0.5;
      const zoneCy = zoneRect.top + zoneRect.height * 0.5;
      const baseW = joyBase ? joyBase.offsetWidth : 108;
      joyMaxR = Math.max(24, baseW * 0.42);

      // Gentle floating recenter toward initial thumb contact without drifting outside zone
      const shiftX = clamp((e.clientX - zoneCx) * 0.35, -10, 10);
      const shiftY = clamp((e.clientY - zoneCy) * 0.35, -10, 10);
      joyOriginX = zoneCx + shiftX;
      joyOriginY = zoneCy + shiftY;
      if (joyBase) {
        joyBase.style.transform = `translate3d(${shiftX.toFixed(1)}px, ${shiftY.toFixed(1)}px, 0)`;
      }

      updateJoystickFromEvent(e.clientX, e.clientY);
    });

    joyZone.addEventListener('pointermove', (e) => {
      if (joyPointerId !== e.pointerId) return;
      e.preventDefault();
      updateJoystickFromEvent(e.clientX, e.clientY);
    });

    const endJoy = (e: PointerEvent): void => {
      if (joyPointerId !== e.pointerId) return;
      resetJoystick();
    };
    joyZone.addEventListener('pointerup', endJoy);
    joyZone.addEventListener('pointercancel', endJoy);
    joyZone.addEventListener('lostpointercapture', endJoy);
  }

  const bindTouchButton = (
    btn: HTMLElement | null,
    onDown: () => void,
    onUp?: () => void,
  ): void => {
    if (!btn) return;
    let activePointerId: number | null = null;

    const resetBtn = (): void => {
      if (activePointerId !== null || btn.classList.contains('pressed')) {
        activePointerId = null;
        btn.classList.remove('pressed');
        onUp?.();
      }
    };
    touchButtonResetters.push(resetBtn);

    btn.addEventListener('contextmenu', preventContextMenu);

    btn.addEventListener('pointerdown', (e) => {
      if (activePointerId !== null && activePointerId !== e.pointerId) return;
      e.preventDefault();
      unlockAudioOnce();
      lastInputWasMouse = false;
      if (e.pointerType === 'touch' && !touchLocked) {
        touchLocked = true;
        syncMobileMode();
      }

      activePointerId = e.pointerId;
      btn.classList.add('pressed');
      try {
        btn.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic pointer events may not support capture
      }
      onDown();
    });

    const release = (e: PointerEvent): void => {
      if (activePointerId !== e.pointerId) return;
      activePointerId = null;
      btn.classList.remove('pressed');
      onUp?.();
    };
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('lostpointercapture', release);
  };

  bindTouchButton(
    touchBtnAttack,
    () => {
      touchAttackHeld = true;
      attackJustPressed = true;
    },
    () => {
      touchAttackHeld = false;
    },
  );
  bindTouchButton(touchBtnDash, () => {
    dashJustPressed = true;
  });
  bindTouchButton(
    touchBtnBurrow,
    () => {
      touchBurrowHeld = true;
      burrowJustPressed = true;
    },
    () => {
      touchBurrowHeld = false;
    },
  );
  bindTouchButton(touchBtnUlt, () => {
    ultJustPressed = true;
  });

  // ==================== SMART AUTO-AIM & PARRY ASSIST (MOBILE + DESKTOP) ====================
  const resolveSmartAutoAim = (
    snap: RenderSnapshot,
    wantsAttack: boolean,
    moveX: number,
    moveY: number,
  ): {
    aimX: number;
    aimY: number;
    useAimVector: boolean;
    reticleTarget: AimTarget | null;
  } => {
    const px = snap.player.x;
    const py = snap.player.y;
    const moveMag = Math.hypot(moveX, moveY);
    if (moveMag >= 0.15) {
      aimVecX = moveX / moveMag;
      aimVecY = moveY / moveMag;
    }

    // Priority 1: Incoming deflectable enemy projectile within parry threat range (<= 135px)
    let bestProjDist = PARRY_LOCK_RANGE;
    let parryTarget: { x: number; y: number } | null = null;
    for (let i = 0; i < snap.projectiles.length; i++) {
      const proj = snap.projectiles[i];
      if (proj.owner !== 'enemy' || proj.parried) continue;
      const toPx = px - proj.x;
      const toPy = py - proj.y;
      const dist = Math.hypot(toPx, toPy);
      if (dist > bestProjDist) continue;
      const speed = Math.hypot(proj.vx, proj.vy);
      if (speed > 1 && dist > 1) {
        const dot = (proj.vx * toPx + proj.vy * toPy) / (speed * dist);
        if (dot <= 0.2) continue;
      }
      bestProjDist = dist;
      parryTarget = { x: proj.x, y: proj.y };
    }

    // Priority 2: Nearest living enemy or boss within 360px (with soft bias toward movement dir)
    let bestEnemyScore = Infinity;
    let enemyTarget: { x: number; y: number } | null = null;
    const enemyLists = [snap.enemies, snap.bosses];
    for (let listIdx = 0; listIdx < enemyLists.length; listIdx++) {
      const list = enemyLists[listIdx];
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (!e.alive) continue;
        const dx = e.x - px;
        const dy = e.y - py;
        const dist = Math.hypot(dx, dy);
        if (dist > ENEMY_LOCK_RANGE) continue;
        let score = dist;
        if (moveMag >= 0.15 && dist > 1) {
          const align = (dx * moveX + dy * moveY) / (dist * moveMag);
          score = dist * (1 - align * 0.28);
        }
        if (score < bestEnemyScore) {
          bestEnemyScore = score;
          enemyTarget = { x: e.x, y: e.y };
        }
      }
    }

    if (parryTarget) {
      const reticleTarget: AimTarget = {
        x: parryTarget.x,
        y: parryTarget.y,
        kind: 'projectile',
      };
      if (wantsAttack) {
        const dx = parryTarget.x - px;
        const dy = parryTarget.y - py;
        const d = Math.hypot(dx, dy);
        if (d > 0.001) {
          aimVecX = dx / d;
          aimVecY = dy / d;
        }
        return {
          aimX: parryTarget.x,
          aimY: parryTarget.y,
          useAimVector: false,
          reticleTarget,
        };
      }
      if (enemyTarget) {
        return {
          aimX: enemyTarget.x,
          aimY: enemyTarget.y,
          useAimVector: false,
          reticleTarget,
        };
      }
      return {
        aimX: aimVecX,
        aimY: aimVecY,
        useAimVector: true,
        reticleTarget,
      };
    }

    if (enemyTarget) {
      const dx = enemyTarget.x - px;
      const dy = enemyTarget.y - py;
      const d = Math.hypot(dx, dy);
      if (d > 0.001) {
        aimVecX = dx / d;
        aimVecY = dy / d;
      }
      return {
        aimX: enemyTarget.x,
        aimY: enemyTarget.y,
        useAimVector: false,
        reticleTarget: { x: enemyTarget.x, y: enemyTarget.y, kind: 'enemy' },
      };
    }

    // Priority 3: Movement direction (WASD / Virtual joystick) or last facing angle
    return {
      aimX: aimVecX,
      aimY: aimVecY,
      useAimVector: true,
      reticleTarget: null,
    };
  };

  const gamepad = new GamepadInput();

  /** Menu, pause and door buttons; combat input is merged in resolveInputState. */
  const handlePad = (pad: PadFrame): void => {
    if (!pad.connected) {
      setUsingPad(false);
      return;
    }
    if (pad.active) {
      setUsingPad(true);
      hasMouseMovedInCombat = false;
    }
    const phase = controller.getSnapshot().phase;
    if (pad.startPressed && !overlays.isDialogOpen() && (phase === 'playing' || phase === 'paused')) {
      audio.playUiClick();
      controller.togglePause();
      syncAll();
      return;
    }
    const inMenu = navigateMenu(pad, () => {
      if (phase === 'shop') leaveShop();
      if (phase === 'paused') {
        controller.setPaused(false);
        syncAll();
      }
    });
    if (inMenu) return;
    if (phase === 'playing' && controller.getSnapshot().doorsOpen && (pad.doorLeft || pad.doorRight)) {
      controller.chooseDoor(pad.doorLeft ? 'left' : 'right');
      syncAll();
    }
  };

  const resolveInputState = (pad: PadFrame): InputState => {
    const padLive = pad.connected && controller.getSnapshot().phase === 'playing' && !overlays.isDialogOpen();
    if (padLive) {
      attackJustPressed ||= pad.attackPressed;
      dashJustPressed ||= pad.dashPressed;
      burrowJustPressed ||= pad.burrowPressed;
      ultJustPressed ||= pad.ultPressed;
    }
    let moveX = 0;
    let moveY = 0;
    if (pressedKeys.has('KeyA') || pressedKeys.has('ArrowLeft')) moveX -= 1;
    if (pressedKeys.has('KeyD') || pressedKeys.has('ArrowRight')) moveX += 1;
    if (pressedKeys.has('KeyW') || pressedKeys.has('ArrowUp')) moveY -= 1;
    if (pressedKeys.has('KeyS') || pressedKeys.has('ArrowDown')) moveY += 1;

    if (moveX === 0 && moveY === 0 && (joyX !== 0 || joyY !== 0)) {
      moveX = joyX;
      moveY = joyY;
    } else if (moveX !== 0 && moveY !== 0) {
      const inv = Math.SQRT1_2;
      moveX *= inv;
      moveY *= inv;
    }

    if (padLive && moveX === 0 && moveY === 0) {
      moveX = pad.moveX;
      moveY = pad.moveY;
    }

    const attackHeld =
      mouseAttackHeld || keyAttackHeld || touchAttackHeld || (padLive && pad.attackHeld);
    const wantsAttack = attackJustPressed || attackHeld;

    const mouseAim = mouseClient ? renderer.clientToArena(mouseClient.x, mouseClient.y) : { x: ARENA_WIDTH * 0.5, y: ARENA_HEIGHT * 0.35 };
    let aimX = useAimVector ? aimVecX : mouseAim.x;
    let aimY = useAimVector ? aimVecY : mouseAim.y;
    let resolvedUseAimVec = useAimVector;

    const snap = controller.getSnapshot();
    const settings = controller.getSettings();
    const isPlaying = snap.phase === 'playing' && !overlays.isDialogOpen();
    const useTouchAimAssist = isMobileMode && !lastInputWasMouse && isPlaying;
    const useDesktopAimAssist =
      !isMobileMode && isPlaying && (!hasMouseMovedInCombat || settings.desktopAutoAim);

    if (padLive && pad.aiming) {
      aimVecX = pad.aimX;
      aimVecY = pad.aimY;
      aimX = pad.aimX;
      aimY = pad.aimY;
      resolvedUseAimVec = true;
      const reach = 130 / Math.max(0.01, Math.hypot(pad.aimX, pad.aimY));
      renderer.setAutoAimTarget(null);
      renderer.setPointerArenaPos({ x: snap.player.x + pad.aimX * reach, y: snap.player.y + pad.aimY * reach });
    } else if (useTouchAimAssist || useDesktopAimAssist) {
      const assisted = resolveSmartAutoAim(snap, wantsAttack, moveX, moveY);
      aimX = assisted.aimX;
      aimY = assisted.aimY;
      resolvedUseAimVec = assisted.useAimVector;
      renderer.setAutoAimTarget(assisted.reticleTarget);
      renderer.setPointerArenaPos(null);
      canvas.classList.remove('hide-cursor');
      setParryWindowCue(isMobileMode && assisted.reticleTarget?.kind === 'projectile');
    } else if (!isMobileMode && isPlaying && hasMouseMovedInCombat) {
      renderer.setAutoAimTarget(null);
      renderer.setPointerArenaPos(mouseAim);
      canvas.classList.add('hide-cursor');
      setParryWindowCue(false);
    } else {
      renderer.setAutoAimTarget(null);
      renderer.setPointerArenaPos(null);
      canvas.classList.remove('hide-cursor');
      setParryWindowCue(false);
    }

    const input: InputState = {
      moveX,
      moveY,
      aimX,
      aimY,
      useAimVector: resolvedUseAimVec,
      attackHeld,
      attackJustPressed,
      dashJustPressed,
      burrowHeld: mouseBurrowHeld || keyBurrowHeld || touchBurrowHeld || (padLive && pad.burrowHeld),
      burrowJustPressed,
      ultJustPressed,
    };

    attackJustPressed = false;
    dashJustPressed = false;
    burrowJustPressed = false;
    ultJustPressed = false;

    return input;
  };

  if (import.meta.env.DEV) {
    // Lets browser checks jump to a given room or state; stripped from production builds
    Object.assign(window, { __ember: { controller, syncAll, renderer: () => renderer } });
  }

  // ==================== MAIN LOOP ====================
  syncAll();
  document.getElementById('boot-bar')?.style.setProperty('transform', 'scaleX(1)');
  const boot = document.getElementById('boot-screen');
  boot?.classList.add('done');
  window.setTimeout(() => boot?.remove(), BOOT_FADE_MS + 40);

  // Opening the context can hold the whole screen still for a second or two (a laptop waking its
  // fast GPU), so it waits until the loading screen has finished fading and the menu is in view
  const stage = new Promise((resolve) => window.setTimeout(resolve, BOOT_FADE_MS + 60)).then(async () => {
    if (controller.getSnapshot().phase === 'title') {
      const hideCombatUi = paintCombatUi(isMobileMode);
      // Two frames, so it has really been drawn once
      await nextFrame();
      await nextFrame();
      hideCombatUi();
      syncAll();
    }
    if (wants3D) openEarlyGl();
    return buildStage();
  });
  void stage
    .then((made) => {
      if (stageLost) return;
      renderer = made;
      renderer.setSettings(controller.getSettings());
      renderer.setMobileMode(isMobileMode);
      renderer.resize();
      renderer.render(controller.getSnapshot(), 0);
      setStageProgress(1);
      stageReady = true;
      document.documentElement.dataset.stage = 'ready';
      renderer.prepareInBackground?.();
      if (queuedLabel) queuedLabel.btn.innerHTML = queuedLabel.html;
      queuedLabel = null;
      const go = queuedRun;
      queuedRun = null;
      go?.();
    })
    .catch((err: unknown) => {
      console.error('The arena could not be prepared:', err);
    });

  let lastTime = performance.now();
  let hudRefreshAcc = 0;

  const frame = (now: number): void => {
    const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;

    // Read combat input before menus act, so the button that closes a menu does not also attack
    const pad = gamepad.poll(dt);
    const wasPlaying = controller.getSnapshot().phase === 'playing';
    handlePad(pad);
    const input = resolveInputState(wasPlaying ? pad : { ...pad, attackPressed: false, dashPressed: false, burrowPressed: false, ultPressed: false });
    const tick = controller.tick(dt, input);

    handlePhaseChange(tick.snapshot.phase);

    if (tick.events.length > 0) {
      renderer.ingestEvents(tick.events, tick.snapshot);
      audio.handleEvents(tick.events);
      triggerHaptics(tick.events);
    }

    audio.syncBgmWithSnapshot(tick.snapshot);
    renderer.render(tick.snapshot, dt);

    hudRefreshAcc += dt;
    if (tick.uiChanged || (tick.snapshot.phase === 'playing' && hudRefreshAcc >= 0.05)) {
      hudRefreshAcc = 0;
      overlays.sync(controller.getUIState());
    }

    window.requestAnimationFrame(frame);
  };

  window.requestAnimationFrame(frame);
}

function start(): void {
  bootstrap().catch((err: unknown) => {
    console.error(err);
    const text = document.getElementById('boot-text');
    if (text) text.textContent = '启动失败，请刷新页面或更新浏览器';
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', start, { once: true });
} else {
  start();
}
