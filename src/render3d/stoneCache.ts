import type { StoneData } from './stoneBake';

/** Stone maps baked ahead of the renderer; taken once, by the first environment of that size. */
let ready: StoneData | null = null;

export function offerStoneData(data: StoneData | null): void {
  ready = data;
}

export function takeStoneData(size: number): StoneData | null {
  const data = ready?.size === size ? ready : null;
  ready = null;
  return data;
}
