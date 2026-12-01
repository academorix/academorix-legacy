import { AsyncLocalStorage } from "node:async_hooks";
import type { identity, tenancy } from "~encore/clients";

import type { CopyRow } from "../services/copy.service";
import type { AcademyInfo, Digits } from "../services/core.service";

/*
 * What a batch of intents (one `emitIntents` request) reads once instead of once per recipient.
 *
 * The scope lives only for the duration of `deliverIntents` (fanout.ts): code outside it (crons,
 * subscriptions, a single `deliverIntent`) finds no scope and reads as before. Everything in it
 * is the academy's own (the scope is tenant-checked at every use), held for the seconds of one
 * request, and never logged. Nothing here is a cache across requests.
 *
 *   summary    tenancy's one-row answer for the academy (sandbox / setup mode)
 *   academy    the branding the send frames use
 *   settings   the academy's effective settings (the notification switches, the finance policy)
 *   digits     a recipient's `appearance.digits`, one read per recipient (no batch API exists)
 *   contacts   identity's contacts of the recipients, read in one call per 500
 *   languages  people's guardian language of the recipients, read in one call per 500
 *   multiAcademy  identity's "belongs to two or more academies" per push recipient (V.18), read
 *              for a whole claim in one call per 100 (ACA-2249)
 *   copy       the academy's published copy per key and channel (`renderCopy`), read by the first
 *              send that needs it instead of by every send (ACA-2249); a failed read is not kept
 *
 * A map absent (`undefined`) means "not read in one call": the caller reads per recipient, as it
 * always did (also when the one call failed, so a failure behaves exactly as before).
 */
export interface BatchScope {
  tenantId: string;
  summary?: Promise<
    Awaited<ReturnType<typeof tenancy.tenantSummaries>>["tenants"][number] | undefined
  >;
  academy?: Promise<AcademyInfo>;
  settings?: Promise<{ key: string; value: unknown }[]>;
  digits: Map<string, Promise<Digits>>;
  contacts?: Map<string, Awaited<ReturnType<typeof identity.contacts>>["contacts"][number] | null>;
  languages?: Map<string, string | null>;
  multiAcademy?: Map<string, boolean>;
  copy?: Map<string, Promise<CopyRow[]>>;
}

const store = new AsyncLocalStorage<BatchScope>();

/** The scope of the running batch for this academy, or undefined (never another academy's). */
export const batchScope = (tenantId: string): BatchScope | undefined => {
  const s = store.getStore();
  return s && s.tenantId === tenantId ? s : undefined;
};

export const withBatchScope = <T>(tenantId: string, fn: () => Promise<T>): Promise<T> =>
  store.run({ tenantId, digits: new Map() }, fn);

/** `items` through `fn`, at most `limit` at a time; results in the order of `items`. */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const out: R[] = Array.from({ length: items.length });
  let next = 0;
  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await fn(items[i]!, i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/**
 * Start every read at once and settle once all of them have (ACA-2249): the reads a written chunk
 * needs do not depend on each other, so they overlap instead of queueing one behind the other.
 * Never rejects, also for a read that throws before its first await: each read already leaves its
 * map unfilled when it fails, and the sends then read per recipient, as they always did.
 */
export async function readTogether(reads: readonly (() => Promise<unknown>)[]): Promise<void> {
  await Promise.allSettled(
    reads.map((read) => {
      try {
        return read();
      } catch (e) {
        return Promise.reject(e);
      }
    }),
  );
}

/** What a written chunk knows about one new notification, as far as its reads go. */
export interface ChunkRow {
  recipientUserId: string;
  /** An email is planned to go now. */
  mails: boolean;
  /** An emergency push (safeguarding, push) is due now. */
  emergencyPush: boolean;
}

/**
 * Pure (ACA-2249): who a written chunk's reads are for, each recipient once, in chunk order.
 * `mailed`: an email is planned now (identity's contacts, people's languages, then the digits of
 * those with an address). `pushed`: an emergency push is due now (identity's "two or more
 * academies" answer for its label, V.18), exactly the rows the chunk's inline claim takes.
 */
export function chunkReadTargets(rows: readonly ChunkRow[]): {
  mailed: string[];
  pushed: string[];
} {
  const mailed = new Set<string>();
  const pushed = new Set<string>();
  for (const r of rows) {
    if (r.mails) mailed.add(r.recipientUserId);
    if (r.emergencyPush) pushed.add(r.recipientUserId);
  }
  return { mailed: [...mailed], pushed: [...pushed] };
}
