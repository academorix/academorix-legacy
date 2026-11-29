/**
 * Call-to-action clicks on a private page (WEB-T10, landing follow-up 35; lead ruling YES, 19 Nov
 * 2026: privacy over measurement). On a private path (`isPrivatePath`: pay, join, share, signing,
 * certificate, check, magic link) no destination is loaded and no event is sent, and that stays so:
 * a click there is never tracked with its page, its href or its area. It is only counted, as an
 * aggregate: the CTA id (a static, label-safe `data-cta` value) and a count, kept in this tab's
 * `sessionStorage`, and only after the visitor said yes to analytics. When the visitor reaches a
 * public landing page with analytics on, the tally is sent as plain `click` events whose `area` is
 * `private_page` and which carry no href, then cleared. A click that leaves the landing for another
 * origin (the console's sign-up) and never comes back is not counted: that is the price of the ruling.
 *
 * Pure (storage passed in, no React, no imports), so the node test runs it with a fake storage.
 */
export const PRIVATE_CTA_KEY = "academorix.landing.private-cta";
/** The `area` every aggregated click is sent with: where it happened, never which page. */
export const PRIVATE_CTA_AREA = "private_page";
/** At most this many clicks per CTA id are kept, so a stuck tally can never flood a destination. */
export const PRIVATE_CTA_CAP = 20;
/** At most this many CTA ids are kept. */
const MAX_IDS = 20;
const SAFE_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

export interface TallyStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** The CTA id as stored: a static label, or the generic `cta` when it does not look like one. */
export function privateCtaId(id: string | undefined): string {
  return id && SAFE_ID.test(id) ? id : "cta";
}

function read(storage: TallyStorage): Record<string, number> {
  try {
    const raw = storage.getItem(PRIVATE_CTA_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [id, n] of Object.entries(parsed as Record<string, unknown>)) {
      if (!SAFE_ID.test(id) || typeof n !== "number" || !Number.isInteger(n) || n < 1) continue;
      out[id] = Math.min(n, PRIVATE_CTA_CAP);
    }
    return out;
  } catch {
    return {};
  }
}

/** Count one click on a private page. Best effort: a blocked storage just drops it. */
export function tallyPrivateCta(storage: TallyStorage | undefined, id: string | undefined): void {
  if (!storage) return;
  const key = privateCtaId(id);
  const counts = read(storage);
  if (!(key in counts) && Object.keys(counts).length >= MAX_IDS) return;
  counts[key] = Math.min((counts[key] ?? 0) + 1, PRIVATE_CTA_CAP);
  try {
    storage.setItem(PRIVATE_CTA_KEY, JSON.stringify(counts));
  } catch {
    /* storage full or blocked: the click is not counted */
  }
}

/** Read the tally and clear it (one send only). Ids in a stable order. */
export function drainPrivateCta(
  storage: TallyStorage | undefined,
): { target: string; count: number }[] {
  if (!storage) return [];
  const counts = read(storage);
  try {
    storage.removeItem(PRIVATE_CTA_KEY);
  } catch {
    return []; // cannot clear: send nothing rather than the same clicks twice
  }
  return Object.keys(counts)
    .sort()
    .map((target) => ({ target, count: counts[target] ?? 0 }))
    .filter((e) => e.count > 0);
}
