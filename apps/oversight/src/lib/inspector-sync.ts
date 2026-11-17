import type { InspectorHome, OversightApi, QuickNoteTarget } from "@academorix/oversight-api";

import { META, type OutboxStore } from "./outbox-store.ts";
import {
  listedVisits,
  makePack,
  purgeReason,
  visitsToPack,
  type PackRecord,
} from "./visit-pack.ts";

/*
 * The sync of the inspector's day: while the app is open and has a connection it reads the caller's day and
 * the checklist of each visit in it, and keeps them on the device (the visit packs, `visit-pack.ts`), so
 * the app opens and works with no connection. It also forgets what the rules say to forget, and names the
 * visits that are not the caller's any more so the outbox can say so. Pure over its dependencies, no React
 * and no browser object (the node test drives it with a memory store and a fake API).
 *
 *   read      `getInspectorHome`, then `getVisitChecklist` for each visit of today and the next ones that
 *             is not cancelled, three at a time. A visit that fails to read keeps its older pack
 *   forget    packs by `purgeReason`, except a pack whose visit still has unsent items (the person must see
 *             what is waiting), which stays until those are sent or discarded
 *   gone      visits of today or later that the caller's list no longer holds: their unsent items are
 *             marked, never deleted (`applyGone`)
 */

export type SyncApi = Pick<OversightApi, "getInspectorHome" | "getVisitChecklist">;

export interface SyncDeps {
  api: SyncApi;
  store: OutboxStore;
  ownerId: string;
  now: number;
  signal?: AbortSignal;
  /** Visits that have unsent items: their packs are kept. */
  keep?: ReadonlySet<string>;
}

export interface SyncResult {
  home: InspectorHome;
  packed: number;
  /** Visits whose pack could not be read this time. */
  unread: number;
  purged: string[];
  gone: Set<string>;
}

/** The day as it was last kept on the device, and when. */
export interface KeptHome {
  home: InspectorHome;
  at: number;
}

const CONCURRENCY = 3;

async function inBatches<T>(
  list: readonly T[],
  size: number,
  run: (item: T) => Promise<void>,
): Promise<void> {
  for (let at = 0; at < list.length; at += size)
    await Promise.all(list.slice(at, at + size).map(run));
}

export async function syncDay(deps: SyncDeps): Promise<SyncResult> {
  const { api, store, ownerId, now } = deps;
  const options = deps.signal ? { signal: deps.signal } : undefined;
  const home = await api.getInspectorHome(undefined, options);
  const listed = listedVisits(home);
  await store.setMeta(META.home(ownerId), { home, at: now } satisfies KeptHome);
  await store.setMeta(META.listed(ownerId), [...listed]);

  let unread = 0;
  let packed = 0;
  let failure: unknown = null;
  await inBatches(visitsToPack(home), CONCURRENCY, async (inspectionId) => {
    try {
      const checklist = await api.getVisitChecklist({ inspectionId }, options);
      const before = await store.getPack(ownerId, inspectionId);
      await store.putPack(makePack(ownerId, checklist, now, before));
      packed += 1;
    } catch (error) {
      unread += 1;
      failure ??= error;
    }
  });
  // Nothing at all could be read: that is the connection, and the caller says so.
  if (packed === 0 && unread > 0) throw failure;
  await store.setMeta(META.syncedAt(ownerId), now);

  const gone = new Set<string>();
  const purged: string[] = [];
  for (const pack of await store.listPacks(ownerId)) {
    const reason = purgeReason(pack, now, home.today, listed);
    if (reason === "cancelled_or_reassigned") gone.add(pack.inspectionId);
    if (reason && !deps.keep?.has(pack.inspectionId)) purged.push(pack.inspectionId);
  }
  if (purged.length) await store.deletePacks(ownerId, purged);
  return { home, packed, unread, purged, gone };
}

/** What the device kept of the caller's day, or `undefined` (never synced, or signed out). */
export const readKeptHome = (store: OutboxStore, ownerId: string): Promise<KeptHome | undefined> =>
  store.getMeta<KeptHome>(META.home(ownerId));

export const readKeptPack = (
  store: OutboxStore,
  ownerId: string,
  inspectionId: string,
): Promise<PackRecord | undefined> => store.getPack(ownerId, inspectionId);

/**
 * The visits a quick note can go on, drawn from the day (today's, then the next): what `getQuickNotes`
 * answers online, and what the note form offers with no connection.
 */
export function targetsFromHome(home: InspectorHome): QuickNoteTarget[] {
  const today: QuickNoteTarget[] = home.visits
    .filter((s) => s.inspection.status !== "cancelled")
    .map((s) => ({
      inspectionId: s.inspection.id,
      academy: s.inspection.academy,
      kind: s.inspection.kind,
      date: s.inspection.date,
      time: s.inspection.time,
      today: true,
      onSite: s.inspection.status === "on_site",
    }));
  const next: QuickNoteTarget[] = home.next
    .filter((v) => v.status !== "cancelled")
    .map((v) => ({
      inspectionId: v.id,
      academy: v.academy,
      kind: v.kind,
      date: v.date,
      time: v.time,
      today: false,
      onSite: false,
    }));
  return [...today, ...next];
}
