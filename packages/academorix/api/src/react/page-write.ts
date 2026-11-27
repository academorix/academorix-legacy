import type { AcademorixClient } from "../client";
import { useIdempotentWrite } from "./idempotent-write";

/*
 * One write hook shape for the console-page areas (regions, rosters, trials, private sessions,
 * memberships): a fresh idempotency key unless the caller passes one, then invalidate the
 * area's keys plus "admin" (dashboards) and "audit" (every write is audited).
 */

export type WithoutKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };

export function usePageWrite<K extends keyof AcademorixClient>(
  method: K,
  roots: readonly string[],
) {
  return useIdempotentWrite(method, { roots: [...roots, "admin", "audit"] });
}
