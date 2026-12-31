import { NavDir, PadFrame, pickNeighbor } from './gamepad';

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled)';

function activeLayer(): HTMLElement | null {
  const dialog = document.querySelector<HTMLElement>('dialog[open]');
  if (dialog) return dialog;
  return Array.from(document.querySelectorAll<HTMLElement>('.overlay-screen')).find((n) => !n.hidden) ?? null;
}

function targets(layer: HTMLElement): HTMLElement[] {
  return Array.from(layer.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((n) => n.getClientRects().length > 0);
}

function move(layer: HTMLElement, dir: NavDir): void {
  const items = targets(layer);
  const current = items.indexOf(document.activeElement as HTMLElement);
  const focused = items[current];
  if (focused instanceof HTMLInputElement && focused.type === 'range' && (dir === 'left' || dir === 'right')) {
    if (dir === 'right') focused.stepUp();
    else focused.stepDown();
    focused.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  const next = current < 0 ? preferred(items) : pickNeighbor(items.map((n) => n.getBoundingClientRect()), current, dir);
  if (next < 0) {
    // Nothing further that way: scroll long dialogs instead
    layer.querySelector('.dialog-body')?.scrollBy({ top: dir === 'down' ? 120 : dir === 'up' ? -120 : 0 });
    return;
  }
  items[next].focus();
  items[next].scrollIntoView({ block: 'nearest' });
}

function preferred(items: HTMLElement[]): number {
  const i = items.findIndex((n) => n.matches('#btn-continue-run, .btn-hero, .draft-card, .shop-offer-card, #btn-pause-resume, #btn-end-retry'));
  return i >= 0 ? i : 0;
}

/** Drives the visible menu with a gamepad. Returns false when no menu is open. */
export function navigateMenu(pad: PadFrame, onBack: () => void): boolean {
  const layer = activeLayer();
  if (!layer) return false;
  if (pad.nav) move(layer, pad.nav);
  if (pad.confirmPressed) {
    const focused = document.activeElement as HTMLElement | null;
    if (focused && layer.contains(focused) && focused.matches(FOCUSABLE)) focused.click();
    else {
      const items = targets(layer);
      items[preferred(items)]?.focus();
    }
  } else if (pad.backPressed) {
    if (layer instanceof HTMLDialogElement) layer.close();
    else onBack();
  }
  return true;
}
