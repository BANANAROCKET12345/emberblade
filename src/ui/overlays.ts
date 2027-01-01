import {
  BOONS,
  CHAOS_CONTRACTS,
  DUO_BOONS,
  SHOP_RELICS,
  getBoonById,
  getChaosById,
  getDuoBoonById,
  getRelicById,
} from '../data/boons';
import { comboTier } from '../engine/combat';
import { BOSS_LIST, ENEMY_LIST } from '../data/enemies';
import { BOSS_ROOM } from '../data/rooms';
import { MAX_MOON_TIER, MOON_TIERS, UPGRADES, godModeReduction, nextUpgradeCost, upgradeValue } from '../data/upgrades';
import { WEAPON_LIST, WEAPON_MODS, getWeaponDef, getWeaponModById } from '../data/weapons';
import {
  ELEMENT_META,
  GameSettings,
  MetaProgress,
  PALETTE,
  QualityPreset,
  TouchLayoutPreset,
  UIState,
  WeaponId,
} from '../types';
import { icon, mountIcons } from './icons';

export interface OverlayCallbacks {
  onSelectWeapon: (weaponId: WeaponId) => void;
  onStartRun: () => void;
  onContinueRun: () => void;
  onPickDraft: (optionId: string) => void;
  onRerollDraft: () => void;
  onBuyShopOffer: (offerId: string) => void;
  onRerollShop: () => void;
  onLeaveShop: () => void;
  onChooseDoor: (side: 'left' | 'right') => void;
  onTogglePause: () => void;
  onResumeGame: () => void;
  onRestartRun: () => void;
  onReturnTitle: () => void;
  onEnterEndless: () => void;
  onUpdateSettings: (partial: Partial<GameSettings>) => void;
  onToggleMute: () => void;
  onDismissOnboarding: () => void;
  onResetProgress: () => void;
  onBuyUpgrade: (id: string) => void;
  onSetMoonTier: (tier: number) => void;
  onOnboardingStepDone?: () => void;
}

type CodexTab = 'weapons' | 'boons' | 'chaos' | 'bestiary';
type OnboardingStepKey = 'slashed' | 'dashed' | 'burrowed' | 'parried';

const RING_LENGTH = 2 * Math.PI * 16;
const ACT_NAMES = ['一', '二', '三'];
const PICK_ANIMATION_MS = 420;
/** Badges shown in the HUD before the rest collapses into "+N". */
const MAX_STACKED_BADGES = 6;
const RESET_CONFIRM_TIMEOUT_MS = 4000;

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) {
    throw new Error(`Missing required UI element #${id}`);
  }
  return node as T;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatDuration(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function rarityLabel(rarity: string): string {
  switch (rarity) {
    case 'common':
      return '凡品';
    case 'rare':
      return '稀有';
    case 'epic':
      return '史诗';
    case 'duo':
      return '双重神佑';
    case 'chaos':
      return '混沌契约';
    case 'forge':
      return '铁砧锻造';
    default:
      return rarity.toUpperCase();
  }
}

export class UIOverlays {
  private readonly cb: OverlayCallbacks;
  private lastState: UIState | null = null;
  private activeCodexTab: CodexTab = 'weapons';
  private isMobileMode = false;

  // Diff keys to avoid unnecessary innerHTML churn at 60fps
  private lastWeaponSelectorKey = '';
  private lastRecordsKey = '';
  private lastBuildKey = '';
  private lastDraftKey = '';
  private lastShopKey = '';
  private lastDoorKey = '';
  private lastEndKey = '';
  private lastPauseKey = '';
  private lastSettingsKey = '';
  private lastDashMax = 0;
  private lastCombo = 0;
  private lastGoalIcon = '';
  private lastOfferKey = '';
  private picking = false;

  // Onboarding sound tracking
  private prevOnboarding: Record<OnboardingStepKey, boolean> = {
    slashed: false,
    dashed: false,
    burrowed: false,
    parried: false,
  };
  private onboardingInitialized = false;

  // 2-step inline Reset Save confirmation timers
  private resetConfirmActive = false;
  private resetConfirmTimer: number | null = null;
  private resetFeedbackTimer: number | null = null;

  // DOM References
  private readonly combatHud = el<HTMLElement>('combat-hud');
  private readonly touchControls = el<HTMLElement>('touch-controls');
  private readonly hudRoomBadge = el<HTMLElement>('hud-room-badge');
  private readonly hudWaveBadge = el<HTMLElement>('hud-wave-badge');
  private readonly hudHpLag = el<HTMLElement>('hud-hp-lag');
  private readonly hudGoalIcon = el<HTMLElement>('hud-goal-icon');
  private readonly hudGoalLine = el<HTMLElement>('hud-goal-line');
  private readonly hudGoalTimer = el<HTMLElement>('hud-goal-timer');
  private readonly hudGoalFill = el<HTMLElement>('hud-goal-fill');
  private lastGoalText = '';
  private readonly hudDashWidget = el<HTMLElement>('hud-dash-widget');
  private readonly hudUltRing = el<HTMLElement>('hud-ult-ring');
  private readonly hudHpFill = el<HTMLElement>('hud-hp-fill');
  private readonly hudShieldFill = el<HTMLElement>('hud-shield-fill');
  private readonly hudHpText = el<HTMLElement>('hud-hp-text');
  private readonly hudShieldBadge = el<HTMLElement>('hud-shield-badge');
  private readonly hudGold = el<HTMLElement>('hud-gold');
  private readonly hudDashPips = el<HTMLElement>('hud-dash-pips');
  private readonly hudBurrowWidget = el<HTMLElement>('hud-burrow-widget');
  private readonly hudBurrowRing = document.getElementById('hud-burrow-ring') as SVGCircleElement | null;
  private readonly hudUltWidget = el<HTMLElement>('hud-ult-widget');
  private readonly hudCritIndicator = el<HTMLElement>('hud-crit-indicator');
  private readonly hudStyleCard = el<HTMLElement>('hud-style-card');
  private readonly hudStyleRank = el<HTMLElement>('hud-style-rank');
  private readonly hudStyleCombo = el<HTMLElement>('hud-style-combo');
  private readonly hudStyleFill = el<HTMLElement>('hud-style-fill');
  private readonly altarFills = new Map<string, string>();
  private readonly shopFills = new Map<string, string>();
  private readonly hudBuildBar = el<HTMLElement>('hud-build-bar');
  private readonly hudOnboarding = el<HTMLElement>('hud-onboarding');
  private readonly btnOnboardingDismiss = el<HTMLButtonElement>('btn-onboarding-dismiss');
  private readonly onboardingStepNodes: Record<OnboardingStepKey, HTMLElement | null>;
  private readonly hudBanner = el<HTMLElement>('hud-banner');
  private readonly hudBannerText = el<HTMLElement>('hud-banner-text');

  private readonly btnHudPause = el<HTMLButtonElement>('btn-hud-pause');

  private readonly bossHud = el<HTMLElement>('boss-hud');
  private readonly bossName = el<HTMLElement>('boss-name');
  private readonly bossTitle = el<HTMLElement>('boss-title');
  private readonly bossPhasePips = el<HTMLElement>('boss-phase-pips');
  private readonly bossHpFill = el<HTMLElement>('boss-hp-fill');
  private readonly bossHpText = el<HTMLElement>('boss-hp-text');

  private readonly doorPrompt = el<HTMLElement>('door-prompt');
  private readonly btnDoorLeft = el<HTMLButtonElement>('btn-door-left');
  private readonly btnDoorRight = el<HTMLButtonElement>('btn-door-right');
  private readonly doorLeftIcon = el<HTMLElement>('door-left-icon');
  private readonly doorLeftLabel = el<HTMLElement>('door-left-label');
  private readonly doorLeftSub = el<HTMLElement>('door-left-sub');
  private readonly doorLeftSynergy = el<HTMLElement>('door-left-synergy');
  private readonly doorRightIcon = el<HTMLElement>('door-right-icon');
  private readonly doorRightLabel = el<HTMLElement>('door-right-label');
  private readonly doorRightSub = el<HTMLElement>('door-right-sub');
  private readonly doorRightSynergy = el<HTMLElement>('door-right-synergy');

  private readonly touchUltBtn = el<HTMLButtonElement>('touch-btn-ult');
  private readonly touchUltPct = el<HTMLElement>('touch-ult-pct');
  private readonly touchBurrowBtn = el<HTMLButtonElement>('touch-btn-burrow');
  private readonly touchBurrowSub = el<HTMLElement>('touch-burrow-sub');
  private readonly touchDashBtn = el<HTMLButtonElement>('touch-btn-dash');
  private readonly touchDashPips = el<HTMLElement>('touch-dash-pips');

  // Overlays
  private readonly overlayTitle = el<HTMLElement>('overlay-title');
  private readonly overlayDraft = el<HTMLElement>('overlay-draft');
  private readonly overlayShop = el<HTMLElement>('overlay-shop');
  private readonly overlayPause = el<HTMLElement>('overlay-pause');
  private readonly overlayEnd = el<HTMLElement>('overlay-end');

  private readonly weaponSelector = el<HTMLElement>('weapon-selector');
  private readonly titleRecords = el<HTMLElement>('title-records');
  private readonly btnContinueRun = el<HTMLButtonElement>('btn-continue-run');
  private readonly btnStartRun = el<HTMLButtonElement>('btn-start-run');
  private readonly btnTitleCodex = el<HTMLButtonElement>('btn-title-codex');
  private readonly btnTitleSettings = el<HTMLButtonElement>('btn-title-settings');

  private readonly draftTitle = el<HTMLElement>('draft-title');
  private readonly draftSubtitle = el<HTMLElement>('draft-subtitle');
  private readonly draftCards = el<HTMLElement>('draft-cards');
  private readonly btnDraftReroll = el<HTMLButtonElement>('btn-draft-reroll');
  private readonly draftRerollCost = el<HTMLElement>('draft-reroll-cost');
  private readonly draftGold = el<HTMLElement>('draft-gold');

  private readonly shopTitle = el<HTMLElement>('shop-title');
  private readonly shopSubtitle = el<HTMLElement>('shop-subtitle');
  private readonly shopGold = el<HTMLElement>('shop-gold');
  private readonly shopOffers = el<HTMLElement>('shop-offers');
  private readonly btnShopReroll = el<HTMLButtonElement>('btn-shop-reroll');
  private readonly shopRerollCost = el<HTMLElement>('shop-reroll-cost');
  private readonly btnShopLeave = el<HTMLButtonElement>('btn-shop-leave');

  private readonly pauseSummary = el<HTMLElement>('pause-summary');
  private readonly pauseLiveStats = el<HTMLElement>('pause-live-stats');
  private readonly pauseBuildList = el<HTMLElement>('pause-build-list');
  private readonly pauseBuildCount = el<HTMLElement>('pause-build-count');
  private readonly btnPauseResume = el<HTMLButtonElement>('btn-pause-resume');
  private readonly btnPauseCodex = el<HTMLButtonElement>('btn-pause-codex');
  private readonly btnPauseSettings = el<HTMLButtonElement>('btn-pause-settings');
  private readonly btnPauseRestart = el<HTMLButtonElement>('btn-pause-restart');
  private readonly btnPauseTitle = el<HTMLButtonElement>('btn-pause-title');

  private readonly endTitle = el<HTMLElement>('end-title');
  private readonly endSubtitle = el<HTMLElement>('end-subtitle');
  private readonly endTelemetry = el<HTMLElement>('end-telemetry');
  private readonly endBuildList = el<HTMLElement>('end-build-list');
  private readonly btnEndEndless = el<HTMLButtonElement>('btn-end-endless');
  private readonly btnEndRetry = el<HTMLButtonElement>('btn-end-retry');
  private readonly btnEndTitle = el<HTMLButtonElement>('btn-end-title');

  private readonly hudReviveBadge = el<HTMLElement>('hud-revive-badge');
  private readonly hudAssistBadge = el<HTMLElement>('hud-assist-badge');
  private readonly btnTitleAltar = el<HTMLButtonElement>('btn-title-altar');
  private readonly titleAsh = el<HTMLElement>('title-ash');
  private readonly btnEndAltar = el<HTMLButtonElement>('btn-end-altar');
  private readonly endAsh = el<HTMLElement>('end-ash');
  private readonly endAshEarned = el<HTMLElement>('end-ash-earned');
  private readonly dialogAltar = el<HTMLDialogElement>('dialog-altar');
  private readonly altarAsh = el<HTMLElement>('altar-ash');
  private readonly altarList = el<HTMLElement>('altar-list');
  private readonly setGod = el<HTMLInputElement>('set-god');
  private readonly godPct = el<HTMLElement>('god-pct');
  private readonly setReduceFlash = el<HTMLInputElement>('set-reduce-flash');
  private readonly setContrast = el<HTMLInputElement>('set-contrast');
  private readonly qualityButtons = Array.from(
    el<HTMLElement>('set-quality').querySelectorAll<HTMLButtonElement>('[data-quality]'),
  );
  private lastAltarKey = '';
  private armed: { btn: HTMLButtonElement; html: string; timer: number } | null = null;

  // Native Modal Dialogs
  private readonly dialogCodex = el<HTMLDialogElement>('dialog-codex');
  private readonly dialogSettings = el<HTMLDialogElement>('dialog-settings');
  private readonly codexBody = el<HTMLElement>('codex-body');

  private readonly setMaster = el<HTMLInputElement>('set-master');
  private readonly setMasterVal = el<HTMLOutputElement>('set-master-val');
  private readonly setSfx = el<HTMLInputElement>('set-sfx');
  private readonly setSfxVal = el<HTMLOutputElement>('set-sfx-val');
  private readonly setBgm = el<HTMLInputElement>('set-bgm');
  private readonly setBgmVal = el<HTMLOutputElement>('set-bgm-val');
  private readonly setMute = el<HTMLInputElement>('set-mute');
  private readonly setShake = el<HTMLInputElement>('set-shake');
  private readonly setHitstop = el<HTMLInputElement>('set-hitstop');
  private readonly setDmgNums = el<HTMLInputElement>('set-dmg-nums');
  private readonly setShowHints = el<HTMLInputElement>('set-show-hints');
  private readonly setDesktopAutoAim = el<HTMLInputElement>('set-desktop-autoaim');
  private readonly setTouchLayoutGroup = el<HTMLElement>('set-touch-layout');
  private readonly touchLayoutButtons: HTMLButtonElement[];
  private readonly btnResetSave = el<HTMLButtonElement>('btn-reset-save');
  private readonly btnResetSaveCancel = el<HTMLButtonElement>('btn-reset-save-cancel');
  private readonly resetSaveStatus = el<HTMLElement>('reset-save-status');

  constructor(callbacks: OverlayCallbacks) {
    this.cb = callbacks;
    this.onboardingStepNodes = {
      slashed: this.hudOnboarding.querySelector<HTMLElement>('[data-step="slashed"]'),
      dashed: this.hudOnboarding.querySelector<HTMLElement>('[data-step="dashed"]'),
      burrowed: this.hudOnboarding.querySelector<HTMLElement>('[data-step="burrowed"]'),
      parried: this.hudOnboarding.querySelector<HTMLElement>('[data-step="parried"]'),
    };
    this.touchLayoutButtons = Array.from(
      this.setTouchLayoutGroup.querySelectorAll<HTMLButtonElement>('[data-touch-layout]'),
    );
    mountIcons();
    this.bindEvents();
    this.installDialogLightDismissFallback();
  }

  public isDialogOpen(): boolean {
    return this.dialogCodex.open || this.dialogSettings.open || this.dialogAltar.open;
  }

  public setMobileMode(enabled: boolean): void {
    if (this.isMobileMode === enabled) return;
    this.isMobileMode = enabled;
    this.lastDraftKey = '';
    if (this.lastState) {
      this.sync(this.lastState);
    }
  }

  public openCodex(tab: CodexTab = this.activeCodexTab): void {
    this.activeCodexTab = tab;
    this.renderCodexTabs();
    this.renderCodexContent(this.lastState?.meta);
    if (!this.dialogCodex.open) {
      this.dialogCodex.showModal();
    }
  }

  public openSettings(): void {
    this.cancelResetConfirm();
    if (this.lastState) {
      this.syncSettingsInputs(this.lastState.settings, true);
    }
    if (!this.dialogSettings.open) {
      this.dialogSettings.showModal();
    }
  }

  public closeDialogs(): void {
    if (this.dialogCodex.open) this.dialogCodex.close();
    if (this.dialogSettings.open) this.dialogSettings.close();
    if (this.dialogAltar.open) this.dialogAltar.close();
  }

  public openAltar(): void {
    if (this.lastState) this.renderAltar(this.lastState);
    if (!this.dialogAltar.open) this.dialogAltar.showModal();
  }

  /** Starts a run, asking first when that would erase an unfinished one. */
  public requestNewRun(): void {
    if (this.lastState?.hasSavedRun) this.confirmTwice(this.btnStartRun, '会清除未完成的冒险，再按一次确认', this.cb.onStartRun);
    else this.cb.onStartRun();
  }

  /** Restarting from pause throws the current run away, so it needs a second press. */
  public requestRestart(): void {
    if (this.lastState?.phase === 'paused') this.confirmTwice(this.btnPauseRestart, '放弃本局？再按一次确认', this.cb.onRestartRun);
    else this.cb.onRestartRun();
  }

  private confirmTwice(btn: HTMLButtonElement, label: string, action: () => void): void {
    if (this.armed?.btn === btn) {
      this.disarm();
      action();
      return;
    }
    this.disarm();
    const html = btn.innerHTML;
    btn.textContent = label;
    btn.classList.add('confirming');
    this.armed = { btn, html, timer: window.setTimeout(() => this.disarm(), RESET_CONFIRM_TIMEOUT_MS) };
  }

  private disarm(): void {
    if (!this.armed) return;
    window.clearTimeout(this.armed.timer);
    this.armed.btn.innerHTML = this.armed.html;
    this.armed.btn.classList.remove('confirming');
    this.armed = null;
  }

  /** Lets a card's background fill grow from where it was, although the card itself was rebuilt. */
  private animateFills(root: HTMLElement, last: Map<string, string>): void {
    const cards = [...root.querySelectorAll<HTMLElement>('[data-fill-id]')];
    const next = cards.map((c) => c.style.getPropertyValue('--fill'));
    cards.forEach((c) => c.style.setProperty('--fill', last.get(c.dataset.fillId!) ?? '0'));
    void root.offsetWidth;
    cards.forEach((c, i) => {
      c.style.setProperty('--fill', next[i]);
      last.set(c.dataset.fillId!, next[i]);
    });
  }

  private renderAltar(state: UIState): void {
    const { ash, upgrades, moonTier, moonTierMax } = state.meta;
    this.altarAsh.textContent = String(ash);
    const key = `${ash}|${JSON.stringify(upgrades)}|${moonTier}/${moonTierMax}`;
    if (key === this.lastAltarKey) return;
    this.lastAltarKey = key;
    const focused = (document.activeElement as HTMLElement | null)?.dataset;
    const [focusedId, step] = [focused?.upgrade, focused?.step];
    const rules = moonTier ? MOON_TIERS.slice(0, moonTier).map((m) => m.rule).join('、') : '标准难度';
    const moonPips = MOON_TIERS.map((_, i) => `<span class="stat-pip${i < moonTier ? ' filled' : ''}"></span>`).join('');
    const moon = `
        <div class="altar-row moon-row" style="--weapon-color: ${PALETTE.crimsonBright}">
          <span class="altar-icon" aria-hidden="true">${icon('moon')}</span>
          <div class="altar-copy">
            <div class="altar-name">血月阶 ${moonTier} <span class="stat-pips" aria-label="${moonTier} / ${MAX_MOON_TIER} 阶">${moonPips}</span></div>
            <p>${rules}${moonTier ? `；血烬收获 +${moonTier * 20}%` : ''}</p>
            <small>${moonTierMax === 0 ? '斩落血月君王后，可以挑战更高的难度' : moonTierMax < MAX_MOON_TIER ? `已解锁到 ${moonTierMax} 阶，通关后解锁下一阶` : '已全部解锁'}</small>
          </div>
          <div class="moon-steps">
            <button type="button" class="btn btn-stone" data-step="down" data-moon="${moonTier - 1}" aria-label="降低血月阶" ${moonTier <= 0 ? 'disabled' : ''}>${icon('down')}</button>
            <button type="button" class="btn btn-gold" data-step="up" data-moon="${moonTier + 1}" aria-label="提高血月阶" ${moonTier >= moonTierMax ? 'disabled' : ''}>${icon('up')}</button>
          </div>
        </div>`;
    this.altarList.innerHTML = moon + UPGRADES.map((u) => {
      const rank = upgrades[u.id] ?? 0;
      const cost = nextUpgradeCost(upgrades, u.id);
      const pips = u.costs.map((_, i) => `<span class="stat-pip${i < rank ? ' filled' : ''}"></span>`).join('');
      const now = rank > 0 ? `当前：${u.format(upgradeValue(upgrades, u.id))}` : '尚未强化';
      return `
        <div class="altar-row fill-card${cost === null ? ' is-full' : ''}" data-fill-id="${u.id}" style="--weapon-color: ${u.accent}; --fill-color: ${u.accent}; --fill: ${rank / u.costs.length}">
          <span class="altar-icon" aria-hidden="true">${icon(u.icon)}</span>
          <div class="altar-copy">
            <div class="altar-name">${escapeHtml(u.name)} <span class="stat-pips" aria-label="${rank} / ${u.costs.length} 级">${pips}</span></div>
            <p>${escapeHtml(u.description)}</p>
            <small>${escapeHtml(now)}</small>
          </div>
          <button type="button" class="btn ${cost !== null && ash >= cost ? 'btn-gold' : 'btn-stone'}" data-upgrade="${u.id}" ${cost === null || ash < cost ? 'disabled' : ''}>
            ${cost === null ? '已满级' : `${cost} 血烬`}
          </button>
        </div>`;
    }).join('');
    this.animateFills(this.altarList, this.altarFills);
    if (focusedId) {
      // A finished row has no button left to return to
      const open = `[data-upgrade]:not(:disabled)`;
      const next = this.altarList.querySelector<HTMLElement>(`[data-upgrade="${focusedId}"]:not(:disabled)`) ?? this.altarList.querySelector<HTMLElement>(open);
      (next ?? this.dialogAltar.querySelector<HTMLElement>('.dialog-footer button, .dialog-header button'))?.focus();
    }
    if (step) this.altarList.querySelector<HTMLElement>(`[data-step="${step}"]:not(:disabled), [data-step]:not(:disabled)`)?.focus();
  }

  public sync(state: UIState): void {
    if (this.armed && state.phase !== this.lastState?.phase) this.disarm();
    this.lastState = state;
    if (this.dialogAltar.open) this.renderAltar(state);

    const isPlaying = state.phase === 'playing';
    const showHud =
      state.phase === 'playing' ||
      state.phase === 'paused' ||
      state.phase === 'draft' ||
      state.phase === 'shop';

    this.combatHud.hidden = !showHud;
    // Banners and the combo counter would show through the menus laid over them
    this.combatHud.classList.toggle('behind-menu', !isPlaying);
    this.touchControls.hidden = !isPlaying;
    this.touchControls.classList.toggle('enabled-for-play', isPlaying);

    this.overlayTitle.hidden = state.phase !== 'title';
    this.overlayDraft.hidden = state.phase !== 'draft';
    this.overlayShop.hidden = state.phase !== 'shop';
    this.overlayPause.hidden = state.phase !== 'paused';
    this.overlayEnd.hidden = state.phase !== 'victory' && state.phase !== 'game_over';

    if (state.phase === 'title') {
      this.onboardingInitialized = false;
      this.renderTitleScreen(state);
    }
    if (showHud) {
      this.renderHud(state);
    } else {
      this.hudOnboarding.hidden = true;
    }
    if (state.phase === 'draft' && state.draft) {
      this.renderDraft(state);
    }
    if (state.phase === 'shop' && state.shop) {
      this.renderShop(state);
    }
    if (state.phase === 'paused') {
      this.renderPause(state);
    }
    if (state.phase === 'victory' || state.phase === 'game_over') {
      this.renderEndSummary(state);
    }

    this.syncSettingsInputs(state.settings, false);
  }

  public pickDraftByIndex(index: number): boolean {
    const state = this.lastState;
    if (!state || state.phase !== 'draft' || !state.draft) return false;
    const card = this.draftCards.querySelectorAll<HTMLButtonElement>('.tarot')[index];
    if (!card) return false;
    this.pickCard(card);
    return true;
  }

  public moveDraftFocus(delta: -1 | 1): boolean {
    const state = this.lastState;
    if (!state || state.phase !== 'draft') return false;
    const cards = Array.from(this.draftCards.querySelectorAll<HTMLButtonElement>('.tarot'));
    if (cards.length === 0) return false;
    const active = document.activeElement as HTMLButtonElement | null;
    const curIdx = active ? cards.indexOf(active) : -1;
    const nextIdx =
      curIdx < 0
        ? delta > 0
          ? 0
          : cards.length - 1
        : (curIdx + delta + cards.length) % cards.length;
    cards[nextIdx].focus();
    return true;
  }

  private cancelResetConfirm(): void {
    this.resetConfirmActive = false;
    if (this.resetConfirmTimer !== null) {
      window.clearTimeout(this.resetConfirmTimer);
      this.resetConfirmTimer = null;
    }
    this.btnResetSave.dataset.confirmStep = 'idle';
    this.btnResetSave.classList.remove('confirming');
    this.btnResetSave.textContent = '重置存档';
    this.btnResetSaveCancel.hidden = true;
  }

  private bindEvents(): void {
    this.btnStartRun.addEventListener('click', () => this.requestNewRun());
    this.btnTitleAltar.addEventListener('click', () => this.openAltar());
    this.btnEndAltar.addEventListener('click', () => this.openAltar());
    this.altarList.addEventListener('click', (e) => {
      const id = (e.target as HTMLElement).closest<HTMLElement>('[data-upgrade]')?.dataset.upgrade;
      if (id) this.cb.onBuyUpgrade(id);
      const tier = (e.target as HTMLElement).closest<HTMLElement>('[data-moon]')?.dataset.moon;
      if (tier) this.cb.onSetMoonTier(Number(tier));
    });
    this.setGod.addEventListener('change', () => this.cb.onUpdateSettings({ godMode: this.setGod.checked }));
    this.setReduceFlash.addEventListener('change', () => this.cb.onUpdateSettings({ reduceFlashes: this.setReduceFlash.checked }));
    this.setContrast.addEventListener('change', () => this.cb.onUpdateSettings({ highContrastBullets: this.setContrast.checked }));
    for (const btn of this.qualityButtons) {
      btn.addEventListener('click', () => this.cb.onUpdateSettings({ quality: btn.dataset.quality as QualityPreset }));
    }
    this.btnContinueRun.addEventListener('click', () => this.cb.onContinueRun());
    this.btnTitleCodex.addEventListener('click', () => this.openCodex());
    this.btnTitleSettings.addEventListener('click', () => this.openSettings());

    this.btnHudPause.addEventListener('click', () => this.cb.onTogglePause());

    this.hudBuildBar.addEventListener('keydown', (e) => {
      if (e.code !== 'Enter' && e.code !== 'Space') return;
      // Otherwise the same key would also dash
      e.preventDefault();
      e.stopPropagation();
      this.hudBuildBar.click();
    });

    // Clicking/tapping the HUD build bar opens the mid-run Build & Live Stats Inspector
    this.hudBuildBar.addEventListener('click', () => {
      if (this.lastState?.phase === 'playing' && !this.isDialogOpen()) {
        this.cb.onTogglePause();
      }
    });

    this.btnOnboardingDismiss.addEventListener('click', () => {
      this.cb.onDismissOnboarding();
    });

    this.btnDoorLeft.addEventListener('click', () => this.cb.onChooseDoor('left'));
    this.btnDoorRight.addEventListener('click', () => this.cb.onChooseDoor('right'));

    this.btnDraftReroll.addEventListener('click', () => !this.picking && this.cb.onRerollDraft());
    this.btnShopReroll.addEventListener('click', () => this.cb.onRerollShop());
    this.btnShopLeave.addEventListener('click', () => this.cb.onLeaveShop());

    this.btnPauseResume.addEventListener('click', () => this.cb.onResumeGame());
    this.btnPauseCodex.addEventListener('click', () => this.openCodex());
    this.btnPauseSettings.addEventListener('click', () => this.openSettings());
    this.btnPauseRestart.addEventListener('click', () => this.requestRestart());
    this.btnPauseTitle.addEventListener('click', () => this.cb.onReturnTitle());

    this.btnEndEndless.addEventListener('click', () => this.cb.onEnterEndless());
    this.btnEndRetry.addEventListener('click', () => this.cb.onRestartRun());
    this.btnEndTitle.addEventListener('click', () => this.cb.onReturnTitle());

    // Codex Tabs
    const tabButtons = Array.from(
      this.dialogCodex.querySelectorAll<HTMLButtonElement>('.codex-tab'),
    );
    for (const btn of tabButtons) {
      btn.addEventListener('click', () => {
        const tab = (btn.dataset.tab as CodexTab) ?? 'weapons';
        this.activeCodexTab = tab;
        this.renderCodexTabs();
        this.renderCodexContent(this.lastState?.meta);
      });
      btn.addEventListener('keydown', (e) => {
        const idx = tabButtons.indexOf(btn);
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          const delta = e.key === 'ArrowRight' ? 1 : -1;
          const next = tabButtons[(idx + delta + tabButtons.length) % tabButtons.length];
          next.focus();
          next.click();
        }
      });
    }

    // Settings Controls
    this.setMaster.addEventListener('input', () => {
      const v = Number(this.setMaster.value);
      this.setMasterVal.textContent = `${v}%`;
      this.cb.onUpdateSettings({ masterVolume: v / 100 });
    });
    this.setSfx.addEventListener('input', () => {
      const v = Number(this.setSfx.value);
      this.setSfxVal.textContent = `${v}%`;
      this.cb.onUpdateSettings({ sfxVolume: v / 100 });
    });
    this.setBgm.addEventListener('input', () => {
      const v = Number(this.setBgm.value);
      this.setBgmVal.textContent = `${v}%`;
      this.cb.onUpdateSettings({ bgmVolume: v / 100 });
    });
    this.setMute.addEventListener('change', () => {
      this.cb.onUpdateSettings({ muted: this.setMute.checked });
    });
    this.setShake.addEventListener('change', () => {
      this.cb.onUpdateSettings({ screenShake: this.setShake.checked });
    });
    this.setHitstop.addEventListener('change', () => {
      this.cb.onUpdateSettings({ hitstop: this.setHitstop.checked });
    });
    this.setDmgNums.addEventListener('change', () => {
      this.cb.onUpdateSettings({ showDamageNumbers: this.setDmgNums.checked });
    });
    this.setShowHints.addEventListener('change', () => {
      this.cb.onUpdateSettings({ showHints: this.setShowHints.checked });
    });
    this.setDesktopAutoAim.addEventListener('change', () => {
      this.cb.onUpdateSettings({ desktopAutoAim: this.setDesktopAutoAim.checked });
    });

    for (const btn of this.touchLayoutButtons) {
      btn.addEventListener('click', () => {
        const layout = btn.dataset.touchLayout as TouchLayoutPreset | undefined;
        if (layout === 'arc' || layout === 'large' || layout === 'compact') {
          this.cb.onUpdateSettings({ touchLayout: layout });
        }
      });
      btn.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          const idx = this.touchLayoutButtons.indexOf(btn);
          const delta = e.key === 'ArrowRight' ? 1 : -1;
          const next =
            this.touchLayoutButtons[
              (idx + delta + this.touchLayoutButtons.length) % this.touchLayoutButtons.length
            ];
          next.focus();
          next.click();
        }
      });
    }

    // Safe 2-step inline Reset Save (NEVER window.confirm)
    this.btnResetSave.addEventListener('click', () => {
      if (!this.resetConfirmActive) {
        this.resetConfirmActive = true;
        this.btnResetSave.dataset.confirmStep = 'confirm';
        this.btnResetSave.classList.add('confirming');
        this.btnResetSave.textContent = '再次点击确认清除';
        this.btnResetSaveCancel.hidden = false;
        if (this.resetConfirmTimer !== null) {
          window.clearTimeout(this.resetConfirmTimer);
        }
        this.resetConfirmTimer = window.setTimeout(() => {
          this.cancelResetConfirm();
        }, RESET_CONFIRM_TIMEOUT_MS);
        return;
      }

      this.cancelResetConfirm();
      this.cb.onResetProgress();
      this.resetSaveStatus.textContent = '✓ 本地存档已安全清除';
      this.resetSaveStatus.classList.add('reset-done');
      if (this.resetFeedbackTimer !== null) {
        window.clearTimeout(this.resetFeedbackTimer);
      }
      this.resetFeedbackTimer = window.setTimeout(() => {
        this.resetSaveStatus.textContent = '重置本地存档与战绩';
        this.resetSaveStatus.classList.remove('reset-done');
        this.resetFeedbackTimer = null;
      }, 2600);
    });

    this.btnResetSaveCancel.addEventListener('click', () => {
      this.cancelResetConfirm();
    });

    // Clear returnValue on close per Modern Web Guidance
    this.dialogCodex.addEventListener('close', () => {
      this.dialogCodex.returnValue = '';
    });
    this.dialogSettings.addEventListener('close', () => {
      this.dialogSettings.returnValue = '';
      this.cancelResetConfirm();
    });
  }

  private installDialogLightDismissFallback(): void {
    if ('closedBy' in HTMLDialogElement.prototype) return;
    const dialogs = [this.dialogCodex, this.dialogSettings, this.dialogAltar];
    const isOutside = (e: PointerEvent, dialog: HTMLDialogElement): boolean => {
      const rect = dialog.getBoundingClientRect();
      return (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      );
    };
    for (const dialog of dialogs) {
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = isOutside(e, dialog);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && isOutside(e, dialog)) {
          dialog.close();
        }
      });
    }
  }

  private renderTitleScreen(state: UIState): void {
    this.btnContinueRun.hidden = !state.hasSavedRun;
    this.titleAsh.textContent = String(state.meta.ash);

    const weaponKey = state.selectedWeapon;
    if (weaponKey !== this.lastWeaponSelectorKey && this.lastWeaponSelectorKey) {
      // Same cards, other choice: keep the elements so the open and close can animate
      this.lastWeaponSelectorKey = weaponKey;
      this.weaponSelector.querySelectorAll<HTMLElement>('.weapon-card').forEach((card) => {
        card.setAttribute('aria-checked', String(card.dataset.weapon === weaponKey));
      });
    } else if (weaponKey !== this.lastWeaponSelectorKey) {
      this.lastWeaponSelectorKey = weaponKey;
      this.weaponSelector.innerHTML = WEAPON_LIST.map((w) => {
        const selected = w.id === state.selectedWeapon;
        const renderPips = (count: number) =>
          Array.from({ length: 5 }, (_, i) =>
            `<span class="stat-pip${i < count ? ' filled' : ''}"></span>`,
          ).join('');
        return `
          <button
            type="button"
            class="weapon-card"
            role="radio"
            aria-checked="${selected}"
            data-weapon="${w.id}"
            style="--weapon-color: ${w.color}"
          >
            <div class="weapon-card-head">
              <div>
                <span class="weapon-glyph">${icon(w.id)}</span><span class="weapon-name-zh">${escapeHtml(w.name)}</span>
              </div>
              <span class="weapon-playstyle">${escapeHtml(w.playstyle)}</span>
            </div>
            <div class="weapon-more"><div class="weapon-more-in">
            <p class="weapon-desc">${escapeHtml(w.description)}</p>
            <div class="weapon-stats-grid">
              <div class="weapon-stat-item"><span>攻速</span><div class="stat-pips">${renderPips(w.statsPreview.speed)}</div></div>
              <div class="weapon-stat-item"><span>威力</span><div class="stat-pips">${renderPips(w.statsPreview.power)}</div></div>
              <div class="weapon-stat-item"><span>范围</span><div class="stat-pips">${renderPips(w.statsPreview.range)}</div></div>
              <div class="weapon-stat-item"><span>弹反</span><div class="stat-pips">${renderPips(w.statsPreview.parry)}</div></div>
            </div>
            <div class="weapon-ult-line">
              <span>奥义 · ${escapeHtml(w.ultName)}</span>
              <span>HP ${w.maxHp} · 冲刺×${w.maxDashCharges}</span>
            </div>
            </div></div>
          </button>
        `;
      }).join('');

      this.weaponSelector.querySelectorAll<HTMLButtonElement>('.weapon-card').forEach((card) => {
        card.addEventListener('click', () => {
          const id = card.dataset.weapon as WeaponId;
          if (id) this.cb.onSelectWeapon(id);
        });
      });
    }

    const m = state.meta;
    const recKey = `${m.bestScore}|${m.victories}|${m.totalRuns}|${m.totalParries}|${m.totalPerfectDodges}|${m.totalKills}`;
    if (recKey !== this.lastRecordsKey) {
      this.lastRecordsKey = recKey;
      this.titleRecords.innerHTML = `
        <div class="record-cell"><span class="record-label">最高战绩</span><span class="record-val">${m.bestScore.toLocaleString()}</span></div>
        <div class="record-cell"><span class="record-label">通关 / 出征</span><span class="record-val">${m.victories} / ${m.totalRuns}</span></div>
        <div class="record-cell"><span class="record-label">累计弹反</span><span class="record-val">${m.totalParries}</span></div>
        <div class="record-cell"><span class="record-label">完美闪避</span><span class="record-val">${m.totalPerfectDodges}</span></div>
        <div class="record-cell"><span class="record-label">斩杀强敌</span><span class="record-val">${m.totalKills}</span></div>
      `;
    }
  }

  private renderHud(state: UIState): void {
    const p = state.player;
    this.renderGoal(state);
    this.hudReviveBadge.hidden = state.revivesLeft <= 0;
    this.hudReviveBadge.querySelector('b')!.textContent = String(state.revivesLeft);
    this.hudAssistBadge.hidden = !state.settings.godMode;
    this.hudAssistBadge.textContent = `神力 -${Math.round(state.godModeReduction * 100)}%`;

    // Bars scale instead of changing width: a gradient that stretches makes the browser stall
    const hp = Math.max(0, Math.min(1, p.hp / Math.max(1, p.maxHp)));
    this.hudHpFill.style.transform = this.hudHpLag.style.transform = `scaleX(${hp.toFixed(3)})`;
    this.hudShieldFill.style.transform = `scaleX(${Math.min(1, p.shield / Math.max(1, p.maxHp)).toFixed(3)})`;
    this.hudHpFill.classList.toggle('low', hp < 0.3);
    this.hudHpText.textContent = `${Math.ceil(p.hp)} / ${Math.ceil(p.maxHp)}`;
    this.hudShieldBadge.hidden = p.shield <= 0.5;
    this.hudShieldBadge.querySelector('b')!.textContent = String(Math.ceil(p.shield));

    // Gold
    this.hudGold.textContent = `${Math.floor(p.gold)}`;

    // Dash pips (HUD bar + live dots inside #touch-btn-dash)
    if (p.maxDashCharges !== this.lastDashMax) {
      this.lastDashMax = p.maxDashCharges;
      this.hudDashPips.innerHTML = Array.from(
        { length: p.maxDashCharges },
        () => '<span class="skill-pip"></span>',
      ).join('');
      this.touchDashPips.innerHTML = Array.from(
        { length: p.maxDashCharges },
        () => '<span class="touch-dash-pip"></span>',
      ).join('');
    }
    const pipNodes = this.hudDashPips.children;
    for (let i = 0; i < pipNodes.length; i++) {
      pipNodes[i].classList.toggle('ready', i < p.dashCharges);
    }
    const touchPipNodes = this.touchDashPips.children;
    for (let i = 0; i < touchPipNodes.length; i++) {
      touchPipNodes[i].classList.toggle('ready', i < p.dashCharges);
    }
    this.touchDashBtn.classList.toggle('cooldown', p.dashCharges <= 0);
    this.hudDashWidget.classList.toggle('cooldown', p.dashCharges <= 0);

    // Burrow ring (burrowCooldownRatio: 1 = ready, 0 = just entered cooldown)
    const burrowActive = p.burrowState !== 'none';
    const readyRatio = Math.max(0, Math.min(1, p.burrowCooldownRatio));
    const burrowReady = !burrowActive && readyRatio >= 0.99;
    this.hudBurrowWidget.classList.toggle('burrowing', burrowActive);
    this.hudBurrowWidget.classList.toggle('cooldown', !burrowActive && !burrowReady);
    this.touchBurrowBtn.classList.toggle('burrowing', burrowActive);
    this.touchBurrowBtn.classList.toggle('cooldown', !burrowActive && !burrowReady);
    this.touchBurrowBtn.style.setProperty('--cd-progress', (burrowActive ? 1 : readyRatio).toFixed(3));
    this.touchBurrowSub.textContent = burrowActive
      ? '潜行中'
      : burrowReady
        ? '就绪'
        : `${Math.floor(readyRatio * 100)}%`;
    if (this.hudBurrowRing) {
      const offset = burrowActive ? 0 : (1 - readyRatio) * RING_LENGTH;
      this.hudBurrowRing.style.strokeDashoffset = offset.toFixed(1);
    }

    // Ultimate meter
    const ultPct = Math.max(0, Math.min(100, (p.ultCharge / Math.max(1, p.maxUltCharge)) * 100));
    const ultReady = ultPct >= 99.5;
    this.hudUltRing.style.strokeDashoffset = ((1 - ultPct / 100) * RING_LENGTH).toFixed(1);
    this.hudUltWidget.classList.toggle('ready', ultReady);
    this.touchUltPct.textContent = ultReady ? '就绪' : `${Math.floor(ultPct)}%`;
    this.touchUltBtn.classList.toggle('ready', ultReady);
    this.touchUltBtn.style.setProperty('--ult-progress', (ultPct / 100).toFixed(3));

    // Guaranteed Crit badge
    this.hudCritIndicator.hidden = !p.guaranteedCrit;

    // Combo: only on screen while there is one
    const st = state.style;
    this.hudStyleCard.hidden = st.comboCount < 2;
    this.hudStyleCard.className = `combo rank-${st.rank} tier-${comboTier(st.comboCount)}`;
    this.hudStyleRank.textContent = st.rank;
    this.hudStyleCombo.textContent = String(st.comboCount);
    if (st.comboCount > this.lastCombo) {
      this.hudStyleCombo.getAnimations?.().forEach((a) => a.cancel());
      this.hudStyleCombo.animate?.([{ transform: 'scale(1.28)' }, { transform: 'scale(1)' }], { duration: 130, easing: 'ease-out' });
    }
    this.lastCombo = st.comboCount;
    const fill = st.rank === 'SSS' ? 1 : Math.max(0, Math.min(1, st.score / Math.max(1, st.nextThreshold)));
    this.hudStyleFill.style.transform = `scaleX(${fill.toFixed(3)})`;

    // Active Build Icon Bar
    const buildKey = [
      p.activeDuos.join(','),
      p.activeBoons.join(','),
      p.activeChaos.join(','),
      p.weaponMods.join(','),
      p.activeRelics.join(','),
    ].join('|');
    if (buildKey !== this.lastBuildKey) {
      this.lastBuildKey = buildKey;
      this.renderBuildBar(p);
    }

    // Room 1 Interactive Onboarding Checklist
    this.renderOnboarding(state);

    // Center Banner Toast
    if (state.bannerMessage && state.bannerMessage.timer > 0) {
      this.hudBanner.hidden = false;
      this.hudBanner.style.setProperty('--banner-accent', state.bannerMessage.accent);
      this.hudBannerText.textContent = state.bannerMessage.text;
    } else {
      this.hudBanner.hidden = true;
    }

    // Boss Nameplate & Multi-Phase HP Bar
    if (state.bossBanner && state.bossBanner.active) {
      const b = state.bossBanner;
      this.bossHud.hidden = false;
      this.bossName.textContent = b.name;
      this.bossTitle.textContent = b.title;
      const bossPct = Math.max(0, Math.min(100, (b.hp / Math.max(1, b.maxHp)) * 100));
      this.bossHpFill.style.transform = `scaleX(${(bossPct / 100).toFixed(3)})`;
      this.bossHpText.textContent = `${Math.ceil(bossPct)}%`;
      this.bossPhasePips.innerHTML = Array.from(
        { length: b.totalPhases },
        (_, i) => `<span class="boss-phase-pip${i < b.phase ? ' active' : ''}"></span>`,
      ).join('');
    } else {
      this.bossHud.hidden = true;
    }

    // Twin-Door Quick-Pick Prompt
    const showDoors = state.phase === 'playing' && state.roomCleared && state.doors.length > 0;
    this.doorPrompt.hidden = !showDoors;
    if (showDoors) {
      const doorKey = state.doors
        .map((d) => `${d.side}:${d.rewardType}:${d.label}:${d.sublabel}:${d.synergyHint ?? ''}`)
        .join('|');
      if (doorKey !== this.lastDoorKey) {
        this.lastDoorKey = doorKey;
        const left = state.doors.find((d) => d.side === 'left') ?? state.doors[0];
        const right = state.doors.find((d) => d.side === 'right') ?? state.doors[1];
        if (left) {
          this.btnDoorLeft.hidden = false;
          this.btnDoorLeft.style.setProperty('--door-accent', left.accent);
          this.doorLeftIcon.innerHTML = icon(left.icon);
          this.doorLeftLabel.textContent = left.label;
          this.doorLeftSub.textContent = left.sublabel;
          if (left.synergyHint) {
            this.doorLeftSynergy.hidden = false;
            this.doorLeftSynergy.textContent = left.synergyHint;
          } else {
            this.doorLeftSynergy.hidden = true;
          }
        } else {
          this.btnDoorLeft.hidden = true;
        }
        if (right) {
          this.btnDoorRight.hidden = false;
          this.btnDoorRight.style.setProperty('--door-accent', right.accent);
          this.doorRightIcon.innerHTML = icon(right.icon);
          this.doorRightLabel.textContent = right.label;
          this.doorRightSub.textContent = right.sublabel;
          if (right.synergyHint) {
            this.doorRightSynergy.hidden = false;
            this.doorRightSynergy.textContent = right.synergyHint;
          } else {
            this.doorRightSynergy.hidden = true;
          }
        } else {
          this.btnDoorRight.hidden = true;
        }
      }
    }
  }

  /** Top centre: where the hero is and what this room wants. */
  private renderGoal(state: UIState): void {
    const o = state.objective;
    const boss = state.roomInAct >= BOSS_ROOM;
    this.hudRoomBadge.textContent = `${state.endless ? `无尽 ${state.endlessLoop} · ` : ''}第${ACT_NAMES[state.act - 1]}幕 · ${boss ? '首领殿' : `${state.roomInAct}/${BOSS_ROOM}`}${state.moonTier ? ` · 阶${state.moonTier}` : ''}`;
    const wave = `波次 ${Math.min(state.waveIndex + 1, state.totalWaves)}/${state.totalWaves}`;
    let text = wave;
    let glyph = 'swords';
    let timer = -1;
    if (state.chest === 'ambush') [text, glyph] = ['击败宝箱伏兵', 'chest'];
    else if (state.roomCleared) [text, glyph] = [state.chest === 'ready' ? '可斩开宝箱' : '已肃清', state.chest === 'ready' ? 'chest' : 'check'];
    else if (boss) [text, glyph] = ['首领战', 'skull'];
    else if (o.kind === 'survive') {
      [text, glyph] = [`坚守 ${Math.ceil(o.timeLeft)} 秒`, o.icon];
      timer = o.timeLeft / o.duration;
    } else if (o.kind === 'bounty' && o.status === 'active') {
      [text, glyph] = [`悬赏 ${Math.ceil(o.timeLeft)} 秒`, o.icon];
      timer = o.timeLeft / o.duration;
    } else if (o.kind === 'bounty') [text, glyph] = [`${o.status === 'won' ? '悬赏达成' : '悬赏逾期'} · ${wave}`, o.icon];
    else if (o.kind === 'ritual') [text, glyph] = [`破阵 · 剩 ${o.left ?? 0} 座`, o.icon];
    else if (o.kind === 'champion' && o.status === 'active') {
      [text, glyph] = ['击败先锋', o.icon];
      timer = o.timeLeft / o.duration;
    } else if (o.kind === 'cursed') [text, glyph] = [`诅咒宝箱 · ${wave}`, o.icon];
    if (text !== this.lastGoalText) {
      this.lastGoalText = text;
      // Each half stays whole, so a narrow phone can stack them
      this.hudWaveBadge.innerHTML = text.split(' · ').map((part) => `<span>${escapeHtml(part)}</span>`).join('<span class="goal-dot"> · </span>');
    }
    if (glyph !== this.lastGoalIcon) {
      this.lastGoalIcon = glyph;
      this.hudGoalIcon.innerHTML = icon(glyph);
    }
    this.hudGoalLine.classList.toggle('urgent', timer >= 0 && o.kind !== 'champion' && o.timeLeft < 6);
    this.hudGoalTimer.hidden = timer < 0;
    if (timer >= 0) this.hudGoalFill.style.transform = `scaleX(${timer.toFixed(3)})`;
  }

  private renderOnboarding(state: UIState): void {
    const ob = state.onboarding;
    const allDone = ob.slashed && ob.dashed && ob.burrowed && ob.parried;
    const inRoom1 =
      state.phase === 'playing' &&
      state.act === 1 &&
      state.roomInAct === 1 &&
      !state.endless &&
      !state.roomCleared &&
      state.settings.showHints &&
      !ob.dismissed;

    const steps: OnboardingStepKey[] = ['slashed', 'dashed', 'burrowed', 'parried'];
    let newlyCompleted = false;

    for (const step of steps) {
      const done = ob[step];
      if (this.onboardingInitialized && inRoom1 && done && !this.prevOnboarding[step]) {
        newlyCompleted = true;
      }
      this.prevOnboarding[step] = done;

      const node = this.onboardingStepNodes[step];
      if (node) {
        node.classList.toggle('done', done);
        const checkEl = node.querySelector<HTMLElement>('.onboarding-check');
        if (checkEl) {
          const want = done ? 'check' : 'ring';
          if (checkEl.dataset.state !== want) {
            checkEl.dataset.state = want;
            checkEl.innerHTML = icon(want);
          }
        }
      }
    }

    this.onboardingInitialized = true;
    if (newlyCompleted) {
      this.cb.onOnboardingStepDone?.();
    }

    this.hudOnboarding.hidden = !(inRoom1 && !allDone);
  }

  private renderBuildBar(p: UIState['player']): void {
    const badges: string[] = [];

    for (const id of p.activeDuos) {
      const duo = getDuoBoonById(id);
      if (!duo) continue;
      badges.push(
        `<div class="build-badge duo" tabindex="0" style="--badge-accent: ${duo.color}">
          <span aria-hidden="true">${icon(duo.icon)}</span>
          <div class="build-badge-tooltip"><strong>${escapeHtml(duo.name)} · 双重神佑</strong><span>${escapeHtml(duo.description)}</span></div>
        </div>`,
      );
    }

    // Deduplicate stacked boons with count badge
    const boonCounts = new Map<string, number>();
    for (const id of p.activeBoons) {
      boonCounts.set(id, (boonCounts.get(id) ?? 0) + 1);
    }
    for (const [id, count] of boonCounts.entries()) {
      const boon = getBoonById(id);
      if (!boon) continue;
      const stackLabel = count > 1 ? ` ×${count}` : '';
      badges.push(
        `<div class="build-badge" tabindex="0" style="--badge-accent: ${boon.color}">
          <span aria-hidden="true">${icon(boon.icon)}</span>
          <div class="build-badge-tooltip"><strong>${escapeHtml(boon.name)}${stackLabel}</strong><span>${escapeHtml(boon.description)}</span></div>
        </div>`,
      );
    }

    for (const id of p.activeChaos) {
      const c = getChaosById(id);
      if (!c) continue;
      badges.push(
        `<div class="build-badge chaos" tabindex="0" style="--badge-accent: ${c.accent}">
          <span aria-hidden="true">${icon(c.icon)}</span>
          <div class="build-badge-tooltip"><strong>${escapeHtml(c.name)} · 混沌</strong><span>${icon('up', 'good')} ${escapeHtml(c.upside)}<br/>${icon('down', 'bad')} ${escapeHtml(c.downside)}</span></div>
        </div>`,
      );
    }

    for (const id of p.weaponMods) {
      const m = getWeaponModById(id);
      if (!m) continue;
      badges.push(
        `<div class="build-badge" tabindex="0" style="--badge-accent: ${m.accent}">
          <span aria-hidden="true">${icon(m.icon)}</span>
          <div class="build-badge-tooltip"><strong>${escapeHtml(m.name)} · 锻造</strong><span>${escapeHtml(m.description)}</span></div>
        </div>`,
      );
    }

    for (const id of p.activeRelics) {
      const r = getRelicById(id);
      if (!r) continue;
      badges.push(
        `<div class="build-badge" tabindex="0" style="--badge-accent: ${r.accent}">
          <span aria-hidden="true">${icon(r.icon)}</span>
          <div class="build-badge-tooltip"><strong>${escapeHtml(r.name)}</strong><span>${escapeHtml(r.description)}</span></div>
        </div>`,
      );
    }

    this.hudBuildBar.classList.toggle('has-items', badges.length > 0);
    // A long build overlaps into one tidy stack; hovering spreads it out again
    const extra = badges.length - MAX_STACKED_BADGES;
    this.hudBuildBar.classList.toggle('stacked', extra > 0);
    this.hudBuildBar.innerHTML = badges.join('') + (extra > 0 ? `<div class="build-badge build-more">+${extra}</div>` : '');
  }

  private renderDraft(state: UIState): void {
    const draft = state.draft;
    if (!draft) return;

    const offerKey = draft.options.map((o) => `${o.id}:${o.stackCount ?? 0}`).join(',');
    const key = [draft.kind, draft.title, draft.rerollCost, draft.canReroll, Math.floor(state.player.gold), this.isMobileMode ? 'm' : 'd', offerKey].join('|');
    if (key === this.lastDraftKey) return;
    this.lastDraftKey = key;
    this.picking = false;

    this.overlayDraft.style.setProperty('--draft-accent', draft.accent);
    this.draftTitle.textContent = draft.title;
    this.draftSubtitle.textContent = draft.subtitle;
    this.draftGold.textContent = `${Math.floor(state.player.gold)}`;

    this.btnDraftReroll.hidden = !draft.canReroll;
    this.draftRerollCost.textContent = `${draft.rerollCost}`;
    this.btnDraftReroll.disabled = !draft.canReroll || state.player.gold < draft.rerollCost;

    this.draftCards.innerHTML = draft.options
      .map((opt, idx) => {
        const hints = [
          opt.technique ? `<span class="tarot-hint is-technique">${icon('swords')}改变招式</span>` : '',
          opt.synergyHint ? `<span class="tarot-hint is-synergy">${icon('spark')}${escapeHtml(opt.synergyHint.replace(/^✦\s*/, ''))}</span>` : '',
          opt.downside ? `<span class="tarot-hint is-price">${icon('warn')}代价：${escapeHtml(opt.downside)}</span>` : '',
          opt.stackCount ? `<span class="tarot-hint">已有 ${opt.stackCount} 层</span>` : '',
        ].join('');
        return `
          <button type="button" class="tarot rarity-${opt.rarity}" data-option-id="${escapeHtml(opt.id)}" style="--card-accent: ${opt.color}; --i: ${idx}">
            <span class="tarot-rarity">${escapeHtml(rarityLabel(opt.rarity))}</span>
            <span class="tarot-art">
              <svg class="tarot-sigil" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="54"/><circle cx="60" cy="60" r="46" stroke-dasharray="2 5"/><path d="M60 2l7 12-7 12-7-12ZM60 94l7 12-7 12-7-12ZM2 60l12-7 12 7-12 7ZM94 60l12-7 12 7-12 7Z"/></svg>
              ${icon(opt.icon)}
            </span>
            <span class="tarot-copy">
              <strong class="tarot-name">${escapeHtml(opt.name)}</strong>
              <span class="tarot-desc">${escapeHtml(opt.description)}</span>
              ${hints ? `<span class="tarot-hints">${hints}</span>` : ''}
            </span>
            ${this.isMobileMode ? '' : `<kbd class="tarot-key">${idx + 1}</kbd>`}
          </button>`;
      })
      .join('');

    // Cards turn over once per offer, not when only the wallet changes
    this.draftCards.classList.toggle('deal', offerKey !== this.lastOfferKey);
    this.lastOfferKey = offerKey;
    this.draftCards.querySelectorAll<HTMLButtonElement>('.tarot').forEach((btn) => {
      btn.addEventListener('click', () => this.pickCard(btn));
    });
  }

  /** The chosen card flares and the others fall away before the run goes on. */
  private pickCard(card: HTMLButtonElement): void {
    const id = card.dataset.optionId;
    if (!id || this.picking) return;
    this.picking = true;
    this.lastOfferKey = '';
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.draftCards.classList.remove('deal');
    this.draftCards.querySelectorAll('.tarot').forEach((c) => c.classList.add(c === card ? 'chosen' : 'folded'));
    window.setTimeout(() => {
      this.picking = false;
      this.lastDraftKey = '';
      this.cb.onPickDraft(id);
    }, calm ? 0 : PICK_ANIMATION_MS);
  }

  private renderShop(state: UIState): void {
    const shop = state.shop;
    if (!shop) return;

    const gold = Math.floor(state.player.gold);
    const key = [
      gold,
      shop.rerollCost,
      shop.canReroll,
      shop.offers.map((o) => `${o.offerId}:${o.purchased}:${o.price}`).join(','),
    ].join('|');
    if (key === this.lastShopKey) return;
    this.lastShopKey = key;

    this.shopTitle.textContent = shop.title;
    this.shopSubtitle.textContent = shop.subtitle;
    this.shopGold.textContent = `${gold}`;

    this.shopRerollCost.textContent = `${shop.rerollCost}`;
    this.btnShopReroll.disabled = !shop.canReroll || gold < shop.rerollCost;

    const active = document.activeElement as HTMLElement | null;
    const hadFocus = this.overlayShop.contains(active);
    const focusedOffer = active?.dataset.offerId;
    this.shopOffers.innerHTML = shop.offers
      .map((offer) => {
        const unaffordable = !offer.purchased && gold < offer.price;
        const shortfall = unaffordable ? Math.ceil(offer.price - gold) : 0;
        const priceText = offer.purchased ? '已售罄' : `${icon('coin')}${offer.price}`;
        const shortfallHtml = unaffordable
          ? `<div class="shop-shortfall">还差 ${shortfall}</div>`
          : '';
        return `
          <button
            type="button"
            class="shop-offer-card fill-card${offer.purchased ? ' purchased' : ''}${unaffordable ? ' is-unaffordable' : ''}"
            data-offer-id="${escapeHtml(offer.offerId)}"
            data-fill-id="${escapeHtml(offer.offerId)}"
            style="--offer-accent: ${offer.accent}; --fill-color: ${offer.accent}; --fill: ${unaffordable ? (gold / offer.price).toFixed(3) : 0}"
            ${offer.purchased || unaffordable ? 'disabled' : ''}
          >
            <div class="shop-offer-head">
              <span class="shop-offer-icon" aria-hidden="true">${icon(offer.icon)}</span>
              <span class="shop-offer-price${unaffordable ? ' unaffordable' : ''}">${priceText}</span>
            </div>
            <div class="shop-offer-name">${escapeHtml(offer.name)}</div>
            <p class="shop-offer-desc">${escapeHtml(offer.description)}</p>
            ${shortfallHtml}
          </button>
        `;
      })
      .join('');

    this.animateFills(this.shopOffers, this.shopFills);
    // Buying rebuilds the cards; keyboard and pad carry on from the same place
    if (hadFocus && (focusedOffer || active === this.btnShopReroll)) {
      const cards = [...this.shopOffers.querySelectorAll<HTMLButtonElement>('.shop-offer-card')];
      const from = focusedOffer ? cards.findIndex((c) => c.dataset.offerId === focusedOffer) : -1;
      const next = focusedOffer
        ? [...cards.slice(from), ...cards.slice(0, from)].find((c) => !c.disabled)
        : this.btnShopReroll.disabled ? cards.find((c) => !c.disabled) : this.btnShopReroll;
      (next ?? this.btnShopLeave).focus();
    }
    this.shopOffers.querySelectorAll<HTMLButtonElement>('.shop-offer-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.offerId;
        if (id) this.cb.onBuyShopOffer(id);
      });
    });
  }

  private renderPause(state: UIState): void {
    const p = state.player;
    const ls = state.liveBuildStats;
    const key = [
      state.act,
      state.roomInAct,
      Math.ceil(p.hp),
      Math.ceil(p.maxHp),
      Math.floor(p.gold),
      p.dashCharges,
      state.style.peakRank,
      ls.damageMult,
      ls.attackSpeedMult,
      ls.critChance,
      ls.critMult,
      ls.moveSpeed,
      ls.maxDashCharges,
      ls.damageReduction,
      p.activeDuos.join(','),
      p.activeBoons.join(','),
      p.activeChaos.join(','),
      p.weaponMods.join(','),
      p.activeRelics.join(','),
    ].join('|');
    if (key === this.lastPauseKey) return;
    this.lastPauseKey = key;

    const buildTotal =
      ls.boonCount + ls.duoCount + ls.chaosCount + ls.modCount + ls.relicCount;

    this.pauseSummary.innerHTML = `
      <div>当前位置<strong>${state.endless ? `L${state.endlessLoop} ` : ''}第${ACT_NAMES[state.act - 1]}幕 · ${state.roomInAct}</strong></div>
      <div>生命 / 金币<strong><span>${Math.ceil(p.hp)}/${Math.ceil(p.maxHp)}</span> <span>${icon('coin')}${Math.floor(p.gold)}</span></strong></div>
      <div>风格巅峰<strong>${state.style.peakRank === 'SSS' ? 'SSS' : state.style.peakRank}</strong></div>
      <div>当前兵器<strong>${escapeHtml(getWeaponDef(p.weaponId).name)}</strong></div>
    `;

    const dmgPct = Math.round(ls.damageMult * 100);
    const spdPct = Math.round(ls.attackSpeedMult * 100);
    const critPct = Math.round(ls.critChance * 100);
    const drPct = Math.round(ls.damageReduction * 100);
    const drClass = drPct > 0 ? ' stat-positive' : drPct < 0 ? ' stat-negative' : '';
    const dmgClass = dmgPct > 100 ? ' stat-positive' : dmgPct < 100 ? ' stat-negative' : '';
    const spdClass = spdPct > 100 ? ' stat-positive' : spdPct < 100 ? ' stat-negative' : '';

    this.pauseLiveStats.innerHTML = `
      <div class="live-stat-cell">
        <span class="live-stat-label">攻击倍率</span>
        <strong class="live-stat-val${dmgClass}">${dmgPct}%</strong>
      </div>
      <div class="live-stat-cell">
        <span class="live-stat-label">暴击 / 暴伤</span>
        <strong class="live-stat-val">${critPct}% · ×${ls.critMult.toFixed(2)}</strong>
      </div>
      <div class="live-stat-cell">
        <span class="live-stat-label">攻速倍率</span>
        <strong class="live-stat-val${spdClass}">${spdPct}%</strong>
      </div>
      <div class="live-stat-cell">
        <span class="live-stat-label">移动速度</span>
        <strong class="live-stat-val">${Math.round(ls.moveSpeed)}</strong>
      </div>
      <div class="live-stat-cell">
        <span class="live-stat-label">冲刺充能</span>
        <strong class="live-stat-val">${p.dashCharges} / ${ls.maxDashCharges}</strong>
      </div>
      <div class="live-stat-cell">
        <span class="live-stat-label">伤害减免</span>
        <strong class="live-stat-val${drClass}">${drPct > 0 ? '+' : ''}${drPct}%</strong>
      </div>
    `;

    this.pauseBuildCount.textContent = `${buildTotal} 项`;

    const buildCards: string[] = [];

    for (const id of p.activeDuos) {
      const duo = getDuoBoonById(id);
      if (!duo) continue;
      buildCards.push(`
        <article class="pause-build-item is-duo" style="--item-accent: ${duo.color}">
          <span class="pause-build-icon" aria-hidden="true">${icon(duo.icon)}</span>
          <div class="pause-build-body">
            <div class="pause-build-head">
              <strong>${escapeHtml(duo.name)}</strong>
              <span class="pause-build-pill">双重神佑</span>
            </div>
            <p>${escapeHtml(duo.description)}</p>
          </div>
        </article>
      `);
    }

    const boonCounts = new Map<string, number>();
    for (const id of p.activeBoons) {
      boonCounts.set(id, (boonCounts.get(id) ?? 0) + 1);
    }
    for (const [id, count] of boonCounts.entries()) {
      const boon = getBoonById(id);
      if (!boon) continue;
      const pillText = count > 1 ? `神佑 ×${count}` : ELEMENT_META[boon.element].name;
      buildCards.push(`
        <article class="pause-build-item" style="--item-accent: ${boon.color}">
          <span class="pause-build-icon" aria-hidden="true">${icon(boon.icon)}</span>
          <div class="pause-build-body">
            <div class="pause-build-head">
              <strong>${escapeHtml(boon.name)}</strong>
              <span class="pause-build-pill">${escapeHtml(pillText)}</span>
            </div>
            <p>${escapeHtml(boon.description)}</p>
          </div>
        </article>
      `);
    }

    for (const id of p.activeChaos) {
      const c = getChaosById(id);
      if (!c) continue;
      buildCards.push(`
        <article class="pause-build-item is-chaos" style="--item-accent: ${c.accent}">
          <span class="pause-build-icon" aria-hidden="true">${icon(c.icon)}</span>
          <div class="pause-build-body">
            <div class="pause-build-head">
              <strong>${escapeHtml(c.name)}</strong>
              <span class="pause-build-pill">混沌契约</span>
            </div>
            <p>${icon('up', 'good')} ${escapeHtml(c.upside)} · ${icon('down', 'bad')} ${escapeHtml(c.downside)}</p>
          </div>
        </article>
      `);
    }

    for (const id of p.weaponMods) {
      const m = getWeaponModById(id);
      if (!m) continue;
      buildCards.push(`
        <article class="pause-build-item" style="--item-accent: ${m.accent}">
          <span class="pause-build-icon" aria-hidden="true">${icon(m.icon)}</span>
          <div class="pause-build-body">
            <div class="pause-build-head">
              <strong>${escapeHtml(m.name)}</strong>
              <span class="pause-build-pill">铁砧锻造</span>
            </div>
            <p>${escapeHtml(m.description)}</p>
          </div>
        </article>
      `);
    }

    for (const id of p.activeRelics) {
      const r = getRelicById(id);
      if (!r) continue;
      buildCards.push(`
        <article class="pause-build-item" style="--item-accent: ${r.accent}">
          <span class="pause-build-icon" aria-hidden="true">${icon(r.icon)}</span>
          <div class="pause-build-body">
            <div class="pause-build-head">
              <strong>${escapeHtml(r.name)}</strong>
              <span class="pause-build-pill">黑市圣物</span>
            </div>
            <p>${escapeHtml(r.description)}</p>
          </div>
        </article>
      `);
    }

    this.pauseBuildList.innerHTML =
      buildCards.length > 0
        ? buildCards.join('')
        : '<div class="pause-build-empty">尚未收集神佑或圣物 · 肃清房间步入传送门以构建流派</div>';
  }

  private renderEndSummary(state: UIState): void {
    const isVictory = state.phase === 'victory';
    this.endAsh.textContent = String(state.meta.ash);
    this.endAshEarned.textContent = `+${state.lastAshEarned}`;
    const t = state.telemetry;
    const p = state.player;
    const key = `${state.phase}|${state.act}|${state.roomInAct}|${state.endlessLoop}|${t.score}|${t.kills}|${t.parries}|${t.damageDealt}`;
    if (key === this.lastEndKey) return;
    this.lastEndKey = key;

    // The last boss gets its moment before the summary covers it
    this.overlayEnd.classList.toggle('after-finale', isVictory);
    const panel = this.overlayEnd.querySelector<HTMLElement>('.end-panel');
    panel?.style.setProperty('--end-accent', isVictory ? PALETTE.gold : PALETTE.crimson);

    this.endTitle.textContent = isVictory
      ? state.endless
        ? `无尽血月第 ${state.endlessLoop} 轮制霸`
        : '血月斩断'
      : '葬于血月';

    const weapon = getWeaponDef(p.weaponId);
    this.endSubtitle.textContent = isVictory
      ? `你以「${weapon.name}」斩落血月君王！${state.moonTier < state.meta.moonTierMax ? `血月阶 ${state.moonTier + 1} 已解锁，可在血烬祭坛开启；` : ''}也可以继续挑战无尽血月。`
      : `手持「${weapon.name}」倒在 第${ACT_NAMES[state.act - 1]}幕第 ${state.roomInAct} 室——所有战绩已铭刻于图鉴。`;

    this.btnEndEndless.hidden = !isVictory;

    this.endTelemetry.innerHTML = `
      <div class="telemetry-card"><span class="telemetry-label">抵达关卡</span><span class="telemetry-val">${state.endless ? `L${state.endlessLoop} ` : ''}第${ACT_NAMES[state.act - 1]}幕 ${state.roomInAct}</span></div>
      <div class="telemetry-card"><span class="telemetry-label">最终得分</span><span class="telemetry-val">${Math.floor(t.score).toLocaleString()}</span></div>
      <div class="telemetry-card"><span class="telemetry-label">风格巅峰</span><span class="telemetry-val">${t.peakStyleRank === 'SSS' ? 'SSS' : t.peakStyleRank}</span></div>
      <div class="telemetry-card"><span class="telemetry-label">弹反次数</span><span class="telemetry-val">${t.parries}</span></div>
      <div class="telemetry-card"><span class="telemetry-label">完美闪避</span><span class="telemetry-val">${t.perfectDodges}</span></div>
      <div class="telemetry-card"><span class="telemetry-label">总输出伤害</span><span class="telemetry-val">${Math.floor(t.damageDealt).toLocaleString()}</span></div>
      <div class="telemetry-card"><span class="telemetry-label">斩杀敌人</span><span class="telemetry-val">${t.kills}</span></div>
      <div class="telemetry-card"><span class="telemetry-label">本次耗时</span><span class="telemetry-val">${formatDuration(t.elapsedSeconds)}</span></div>
    `;

    const chips: string[] = [];
    for (const id of p.activeDuos) {
      const d = getDuoBoonById(id);
      if (d) {
        chips.push(`<span class="end-build-chip" style="--chip-accent: ${d.color}">${icon(d.icon)} ${escapeHtml(d.name)}</span>`);
      }
    }
    for (const id of new Set(p.activeBoons)) {
      const b = getBoonById(id);
      if (b) {
        chips.push(`<span class="end-build-chip" style="--chip-accent: ${b.color}">${icon(b.icon)} ${escapeHtml(b.name)}</span>`);
      }
    }
    for (const id of p.activeChaos) {
      const c = getChaosById(id);
      if (c) {
        chips.push(`<span class="end-build-chip" style="--chip-accent: ${c.accent}">${icon(c.icon)} ${escapeHtml(c.name)}</span>`);
      }
    }
    for (const id of p.weaponMods) {
      const m = getWeaponModById(id);
      if (m) {
        chips.push(`<span class="end-build-chip" style="--chip-accent: ${m.accent}">${icon(m.icon)} ${escapeHtml(m.name)}</span>`);
      }
    }
    this.endBuildList.innerHTML =
      chips.length > 0
        ? chips.join('')
        : '<span class="end-build-chip">纯刃出征 · 尚未获得神佑</span>';
  }

  private renderCodexTabs(): void {
    const tabs = this.dialogCodex.querySelectorAll<HTMLButtonElement>('.codex-tab');
    tabs.forEach((btn) => {
      const selected = btn.dataset.tab === this.activeCodexTab;
      btn.setAttribute('aria-selected', String(selected));
    });
  }

  private renderCodexContent(meta?: MetaProgress): void {
    if (this.activeCodexTab === 'weapons') {
      const weaponHtml = WEAPON_LIST.map(
        (w) => `
          <article class="codex-card" style="--entry-accent: ${w.color}">
            <div class="codex-card-head">
              <span class="codex-card-title">${escapeHtml(w.name)}</span>
              <span class="codex-pill">${escapeHtml(w.playstyle)}</span>
            </div>
            <p class="codex-card-desc">${escapeHtml(w.description)}</p>
            <p class="codex-card-desc">三段连招：${w.combo.map((c) => `${c.name}(${c.damage})`).join(' → ')}</p>
            <p class="codex-card-desc">血月奥义：<strong>${escapeHtml(w.ultName)}</strong> — ${escapeHtml(w.ultDescription)}</p>
          </article>
        `,
      ).join('');

      const modsHtml = WEAPON_MODS.map(
        (m) => `
          <article class="codex-card" style="--entry-accent: ${m.accent}">
            <div class="codex-card-head">
              <span class="codex-card-title">${icon(m.icon)} ${escapeHtml(m.name)}</span>
              <span class="codex-pill">${escapeHtml(m.tag)}</span>
            </div>
            <p class="codex-card-desc">${escapeHtml(m.description)}</p>
          </article>
        `,
      ).join('');

      this.codexBody.innerHTML = `
        <h3 class="codex-section-title">三大初始兵器</h3>
        <div class="codex-grid">${weaponHtml}</div>
        <h3 class="codex-section-title">灰烬铁砧 · 武器锻造改造（${WEAPON_MODS.length}）</h3>
        <div class="codex-grid">${modsHtml}</div>
      `;
      return;
    }

    if (this.activeCodexTab === 'boons') {
      const duosHtml = DUO_BOONS.map(
        (d) => `
          <article class="codex-card" style="--entry-accent: ${d.color}">
            <div class="codex-card-head">
              <span class="codex-card-title">${icon(d.icon)} ${escapeHtml(d.name)}</span>
              <span class="codex-pill">双重神佑</span>
            </div>
            <p class="codex-card-desc">${escapeHtml(d.description)}</p>
          </article>
        `,
      ).join('');

      const elementSections = (['ember', 'volt', 'frost', 'blood'] as const)
        .map((elId) => {
          const info = ELEMENT_META[elId];
          const cards = BOONS.filter((b) => b.element === elId)
            .map(
              (b) => `
                <article class="codex-card" style="--entry-accent: ${b.color}">
                  <div class="codex-card-head">
                    <span class="codex-card-title">${icon(b.icon)} ${escapeHtml(b.name)}</span>
                    <span class="codex-pill">${escapeHtml(rarityLabel(b.rarity))}</span>
                  </div>
                  <p class="codex-card-desc">${escapeHtml(b.description)}</p>
                </article>
              `,
            )
            .join('');
          return `
            <h3 class="codex-section-title">${icon(info.icon)} ${escapeHtml(info.name)} · ${escapeHtml(info.patron)}</h3>
            <div class="codex-grid">${cards}</div>
          `;
        })
        .join('');

      this.codexBody.innerHTML = `
        <h3 class="codex-section-title">传奇双重神佑（同时持有双系神佑解锁）</h3>
        <div class="codex-grid">${duosHtml}</div>
        ${elementSections}
      `;
      return;
    }

    if (this.activeCodexTab === 'chaos') {
      const chaosHtml = CHAOS_CONTRACTS.map(
        (c) => `
          <article class="codex-card" style="--entry-accent: ${c.accent}">
            <div class="codex-card-head">
              <span class="codex-card-title">${icon(c.icon)} ${escapeHtml(c.name)}</span>
              <span class="codex-pill">混沌</span>
            </div>
            <p class="codex-card-desc">${icon('up', 'good')} ${escapeHtml(c.upside)}</p>
            <p class="codex-card-sub">${icon('down', 'bad')} ${escapeHtml(c.downside)}</p>
          </article>
        `,
      ).join('');

      const relicsHtml = SHOP_RELICS.map(
        (r) => `
          <article class="codex-card" style="--entry-accent: ${r.accent}">
            <div class="codex-card-head">
              <span class="codex-card-title">${icon(r.icon)} ${escapeHtml(r.name)}</span>
              <span class="codex-pill">${icon('coin')}${r.price}</span>
            </div>
            <p class="codex-card-desc">${escapeHtml(r.description)}</p>
          </article>
        `,
      ).join('');

      this.codexBody.innerHTML = `
        <h3 class="codex-section-title">混沌契约（高风险质变）</h3>
        <div class="codex-grid">${chaosHtml}</div>
        <h3 class="codex-section-title">黑市秘商圣物</h3>
        <div class="codex-grid">${relicsHtml}</div>
      `;
      return;
    }

    // Bestiary & Records
    const bossesHtml = BOSS_LIST.map(
      (b) => `
        <article class="codex-card" style="--entry-accent: ${b.color}">
          <div class="codex-card-head">
            <span class="codex-card-title">${icon('skull')} ${escapeHtml(b.name)}</span>
            <span class="codex-pill">第${ACT_NAMES[b.act - 1]}幕 · HP ${b.hp}${b.isTwinBoss ? '×2' : ''}</span>
          </div>
          <p class="codex-card-desc">${escapeHtml(b.title)} — ${escapeHtml(b.description)}</p>
        </article>
      `,
    ).join('');

    const enemiesHtml = ENEMY_LIST.map(
      (e) => `
        <article class="codex-card" style="--entry-accent: ${e.accent}">
          <div class="codex-card-head">
            <span class="codex-card-title">${escapeHtml(e.name)}</span>
            <span class="codex-pill">${escapeHtml(e.role)}</span>
          </div>
          <p class="codex-card-desc">${escapeHtml(e.description)}</p>
        </article>
      `,
    ).join('');

    const historyHtml =
      meta && meta.runHistory.length > 0
        ? meta.runHistory
            .slice(0, 8)
            .map((r) => {
              const w = getWeaponDef(r.weaponId);
              return `
                <article class="codex-card" style="--entry-accent: ${r.victory ? PALETTE.gold : PALETTE.crimson}">
                  <div class="codex-card-head">
                    <span class="codex-card-title">${r.victory ? '通关' : '陨落'} · ${escapeHtml(w.name)}</span>
                    <span class="codex-pill">${r.score.toLocaleString()} 分</span>
                  </div>
                  <p class="codex-card-desc">第${ACT_NAMES[r.actReached - 1] ?? r.actReached}幕 第 ${r.roomReached} 室 · 风格 ${r.peakStyle} · 弹反 ${r.parries} · 极闪 ${r.perfectDodges} · 耗时 ${formatDuration(r.durationSec)}</p>
                </article>
              `;
            })
            .join('')
        : '<p class="codex-card-desc">暂无出征记录，踏入血月地牢书写你的首战战绩！</p>';

    this.codexBody.innerHTML = `
      <h3 class="codex-section-title">三大幕首领</h3>
      <div class="codex-grid">${bossesHtml}</div>
      <h3 class="codex-section-title">地牢敌军档案</h3>
      <div class="codex-grid">${enemiesHtml}</div>
      <h3 class="codex-section-title">近期战绩记录</h3>
      <div class="codex-grid">${historyHtml}</div>
    `;
  }

  private syncSettingsInputs(settings: GameSettings, force: boolean): void {
    const touchLayout: TouchLayoutPreset = settings.touchLayout ?? 'arc';
    const key = `${Math.round(settings.masterVolume * 100)}|${Math.round(settings.sfxVolume * 100)}|${Math.round(settings.bgmVolume * 100)}|${settings.muted}|${settings.screenShake}|${settings.hitstop}|${settings.showDamageNumbers}|${settings.showHints}|${settings.desktopAutoAim}|${touchLayout}|${settings.godMode}|${settings.reduceFlashes}|${settings.highContrastBullets}|${settings.quality}|${this.lastState?.godModeReduction}`;
    if (!force && key === this.lastSettingsKey) return;
    this.lastSettingsKey = key;

    const m = Math.round(settings.masterVolume * 100);
    const s = Math.round(settings.sfxVolume * 100);
    const b = Math.round(settings.bgmVolume * 100);
    this.setMaster.value = String(m);
    this.setMasterVal.textContent = `${m}%`;
    this.setSfx.value = String(s);
    this.setSfxVal.textContent = `${s}%`;
    this.setBgm.value = String(b);
    this.setBgmVal.textContent = `${b}%`;
    this.setMute.checked = settings.muted;
    this.setShake.checked = settings.screenShake;
    this.setHitstop.checked = settings.hitstop;
    this.setDmgNums.checked = settings.showDamageNumbers;
    this.setShowHints.checked = settings.showHints;
    this.setDesktopAutoAim.checked = settings.desktopAutoAim;
    this.setGod.checked = settings.godMode;
    this.godPct.textContent = `${Math.round(godModeReduction(this.lastState?.meta.assistDeaths ?? 0) * 100)}%`;
    this.setReduceFlash.checked = settings.reduceFlashes;
    this.setContrast.checked = settings.highContrastBullets;
    for (const btn of this.qualityButtons) {
      const selected = btn.dataset.quality === settings.quality;
      btn.setAttribute('aria-checked', String(selected));
      btn.classList.toggle('active', selected);
    }

    document.documentElement.dataset.touchLayout = touchLayout;
    for (const btn of this.touchLayoutButtons) {
      const selected = btn.dataset.touchLayout === touchLayout;
      btn.setAttribute('aria-checked', String(selected));
      btn.classList.toggle('active', selected);
    }
  }
}
