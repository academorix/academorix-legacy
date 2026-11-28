/**
 * Repeated pushes (ACA-2252): the server resends a stuck push once with the same delivery id
 * (ACA-2242), and Expo / Web Push take no idempotency key, so a phone can receive the same alert
 * twice. Every push carries `data.deliveryId`; this module decides which arrival is a repeat.
 *
 * The phone keeps a short ledger of the delivery ids it has shown — the newest 200, none older
 * than 48 hours — each with the notification it was shown as. Pure logic and an injected store,
 * so it runs under the node test runner; `lib/push.ts` wires it to `expo-notifications` and
 * AsyncStorage. It fails open: a store error never hides an alert.
 *
 * Only the opaque delivery id and the notification's own id are kept, never a title or body.
 */

/** How many delivery ids the phone remembers. */
export const LEDGER_MAX = 200;
/** How long a delivery id is remembered. */
export const LEDGER_TTL_MS = 48 * 3_600_000;
/** The AsyncStorage key of the ledger. */
export const LEDGER_KEY = "academorix.push.shownDeliveries";

/** One delivery id this phone has shown, and the notification it was shown as. */
export interface ShownDelivery {
  /** The push's `data.deliveryId`. */
  id: string;
  /** When it was first seen (ms). */
  at: number;
  /** The notification request id it was shown as; a later arrival with another id is a repeat. */
  nid: string | null;
}

/** A notification still in the tray, as much of it as this module reads. */
export interface TrayNotification {
  /** The notification request id. */
  nid: string;
  /** When it was delivered (ms). */
  date: number;
  /** The push's `data`. */
  data: unknown;
}

/** The longest delivery id kept, in UTF-16 code units. */
const DELIVERY_ID_MAX = 256;

/**
 * Any short printable key (the server's per-recipient × channel idempotency key): 1 to 256 code
 * units, none of them a control character (U+0000 to U+001F, U+007F).
 */
export function isDeliveryId(s: string): boolean {
  if (s.length < 1 || s.length > DELIVERY_ID_MAX) return false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c <= 0x1f || c === 0x7f) return false;
  }
  return true;
}

/** The push's delivery id, or null when it carries none (local and older pushes). */
export function deliveryIdOf(data: unknown): string | null {
  if (typeof data !== "object" || data === null || !("deliveryId" in data)) return null;
  const raw = data.deliveryId;
  if (typeof raw !== "string") return null;
  const id = raw.trim();
  return isDeliveryId(id) ? id : null;
}

/** Drops expired entries and keeps the newest `LEDGER_MAX`, newest last. */
export function pruneLedger(list: readonly ShownDelivery[], now: number): ShownDelivery[] {
  return list
    .filter((e) => now - e.at < LEDGER_TTL_MS && e.at <= now + 60_000)
    .sort((a, b) => a.at - b.at)
    .slice(-LEDGER_MAX);
}

/** Reads a stored ledger; anything malformed reads as empty. */
export function parseLedger(raw: string | null | undefined): ShownDelivery[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.flatMap((e: unknown): ShownDelivery[] => {
      if (typeof e !== "object" || e === null) return [];
      const id = "id" in e ? e.id : undefined;
      const at = "at" in e ? e.at : undefined;
      const nid = "nid" in e ? e.nid : undefined;
      if (typeof id !== "string" || !isDeliveryId(id)) return [];
      if (typeof at !== "number" || !Number.isFinite(at)) return [];
      return [{ id, at, nid: typeof nid === "string" ? nid : null }];
    });
  } catch {
    return [];
  }
}

/**
 * Adopts what is in the tray and finds the repeats there: per delivery id the first one shown
 * (the ledger's, else the oldest in the tray) stays, every other notification with that id is a
 * repeat to dismiss. `exceptNid` is a notification being decided right now, left to `arrive`.
 */
export function reconcileTray(
  list: readonly ShownDelivery[],
  tray: readonly TrayNotification[],
  now: number,
  exceptNid?: string,
): { list: ShownDelivery[]; dismiss: string[] } {
  const next = pruneLedger(list, now);
  const dismiss: string[] = [];
  const ordered = [...tray].sort((a, b) => a.date - b.date);
  for (const n of ordered) {
    if (n.nid === exceptNid) continue;
    const id = deliveryIdOf(n.data);
    if (!id) continue;
    const entry = next.find((e) => e.id === id);
    if (!entry) next.push({ id, at: now, nid: n.nid });
    else if (entry.nid === null) entry.nid = n.nid;
    else if (entry.nid !== n.nid) dismiss.push(n.nid);
  }
  return { list: pruneLedger(next, now), dismiss };
}

/**
 * Decides one arriving push: a repeat when its delivery id was already shown as another
 * notification; otherwise it is recorded as shown.
 */
export function rememberDelivery(
  list: readonly ShownDelivery[],
  arrival: { deliveryId: string; nid: string },
  now: number,
): { list: ShownDelivery[]; repeat: boolean } {
  const next = pruneLedger(list, now);
  const entry = next.find((e) => e.id === arrival.deliveryId);
  if (entry) {
    if (entry.nid === null) entry.nid = arrival.nid;
    return { list: next, repeat: entry.nid !== arrival.nid };
  }
  next.push({ id: arrival.deliveryId, at: now, nid: arrival.nid });
  return { list: pruneLedger(next, now), repeat: false };
}

/** Where the ledger is kept (AsyncStorage in the app, a map in tests). */
export interface LedgerStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export interface DeliveryLedger {
  /** Whether an arriving push is a repeat; reconciles the tray first. Never throws. */
  arrive(
    arrival: { data: unknown; nid: string },
    tray: readonly TrayNotification[],
    now?: number,
  ): Promise<{ repeat: boolean; dismiss: string[] }>;
  /** The repeats in the tray to dismiss (on a return to the app). Never throws. */
  sweep(tray: readonly TrayNotification[], now?: number): Promise<string[]>;
}

/**
 * The ledger over a store. Calls run one at a time (two pushes can arrive together), the list is
 * read from the store once and written after every change; a failed write keeps the in-memory one.
 */
export function createDeliveryLedger(store: LedgerStore): DeliveryLedger {
  let list: ShownDelivery[] | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  const load = async (): Promise<ShownDelivery[]> => {
    if (list) return list;
    list = parseLedger(await store.getItem(LEDGER_KEY).catch(() => null));
    return list;
  };
  const save = async (next: ShownDelivery[]) => {
    list = next;
    await store.setItem(LEDGER_KEY, JSON.stringify(next)).catch(() => undefined);
  };
  const serial = <T>(work: () => Promise<T>, fallback: T): Promise<T> => {
    const run = queue.then(work, work).catch(() => fallback);
    queue = run;
    return run;
  };

  return {
    arrive(arrival, tray, now = Date.now()) {
      return serial(
        async () => {
          const deliveryId = deliveryIdOf(arrival.data);
          if (!deliveryId) return { repeat: false, dismiss: [] };
          const swept = reconcileTray(await load(), tray, now, arrival.nid);
          const decided = rememberDelivery(swept.list, { deliveryId, nid: arrival.nid }, now);
          await save(decided.list);
          return { repeat: decided.repeat, dismiss: swept.dismiss };
        },
        { repeat: false, dismiss: [] },
      );
    },
    sweep(tray, now = Date.now()) {
      return serial(async () => {
        const swept = reconcileTray(await load(), tray, now);
        await save(swept.list);
        return swept.dismiss;
      }, []);
    },
  };
}
