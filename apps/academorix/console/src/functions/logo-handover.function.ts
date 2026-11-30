/*
 * Logo handover (M13): when a person enters an academy's workspace, the Academorix mark hands
 * over to the academy's own crest. Pure decisions only — the motion lives in
 * components/platform/logo-handover.tsx. Plays once per academy per device.
 */

/** The storage the handover needs; `localStorage` satisfies it, a test passes a fake. */
export interface HandoverStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** One entry per academy on this device (the tenant id is part of the key). */
export function handoverKey(tenantId: string): string {
  return `academorix:logo-handover:${tenantId}`;
}

/** Tenants already handed over in this page load: the fallback when storage is unavailable. */
const playedThisLoad = new Set<string>();

/** Has this academy's handover already played (on this device, or this page load)? */
export function handoverSeen(tenantId: string, storage: HandoverStorage | null): boolean {
  if (playedThisLoad.has(tenantId)) return true;
  try {
    return storage?.getItem(handoverKey(tenantId)) === "1";
  } catch {
    return false;
  }
}

/** Remember it. Storage may throw (private mode, quota); the page-load set still holds. */
export function markHandoverSeen(tenantId: string, storage: HandoverStorage | null): void {
  playedThisLoad.add(tenantId);
  try {
    storage?.setItem(handoverKey(tenantId), "1");
  } catch {
    /* unavailable: at most once per page load */
  }
}

/** Test seam: forget the page-load memory. */
export function resetHandoverMemory(): void {
  playedThisLoad.clear();
}

/**
 * Should the handover play now? Needs a known tenant and a loaded theme; an academy on the
 * Academorix baseline with no logo has nothing to hand over to; never twice.
 */
export function shouldPlayHandover(input: {
  tenantId: string | null | undefined;
  /** The theme has loaded (a null theme input is not yet known, not "baseline"). */
  themeLoaded: boolean;
  /** The academy has its own logo or brand (not the Academorix baseline). */
  branded: boolean;
  storage: HandoverStorage | null;
}): boolean {
  if (!input.tenantId || !input.themeLoaded || !input.branded) return false;
  return !handoverSeen(input.tenantId, input.storage);
}

/** `localStorage`, or null when the browser refuses it. */
export function browserStorage(): HandoverStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}
