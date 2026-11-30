import { AsyncLocalStorage } from "node:async_hooks";
import type { identity, tenancy } from "~encore/clients";

import type { AcademyInfo, Digits } from "./core";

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
