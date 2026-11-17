import type { SchedulingResource } from "@academorix/domain";
import { config } from "~encore/clients";

import { can } from "../../lib/authz";
import type { AuthData } from "../../lib/auth-data";
import { coded } from "../../lib/errors";
import { idempotencyActor } from "../../lib/idempotency";
import type { Resource } from "./venues";

/*
 * Venue income, slice 2 (wave 6): what the terms and extras endpoints share. Every one of them starts with
 * `requireHireOn`: the flag `facilities.hireIncome` is off everywhere, and off means `not_found` before any read,
 * write or permission-dependent answer (so a caller learns nothing, not even that the feature exists).
 */

export const HIRE_FLAG = "facilities.hireIncome";

/**
 * The kinds of space an academy can hire out. A venue is a container (its halls, courts, pitches and pools are the
 * spaces), and a coach is a person's calendar, never a place.
 */
export const HIREABLE_KINDS: readonly SchedulingResource["kind"][] = [
  "hall",
  "court",
  "pitch",
  "pool",
  "lane",
];

export const isHireable = (r: Pick<SchedulingResource, "kind">): boolean =>
  HIREABLE_KINDS.includes(r.kind);

/** `not_found` while the flag is off for the caller's academy. A flag that cannot be read counts as off (fails closed). */
export async function requireHireOn(a: AuthData): Promise<void> {
  const on = await config.capabilityFlag({ key: HIRE_FLAG }, { authData: a }).then(
    (r) => r.on,
    () => false,
  );
  if (!on) throw coded.notFound("facilities_hire_not_available", "hiring out is not available");
}

/** A space the caller may see, or not_found (the same answer for another academy's id and for an id that never was). */
export function spaceOr404(
  all: Resource[],
  a: Parameters<typeof can>[0],
  spaceId: string,
): Resource {
  const r = all.find((x) => x.id === spaceId && x.kind !== "coach");
  if (!r || !can(a, "facilities.view", r.scopePath))
    throw coded.notFound("facilities_facility_not_found", "space not found");
  return r;
}

/** The op key every hire write uses in its idempotency scope. */
export const hireIdempotency = (a: AuthData & { tenantID: string }, op: string, key: string) => ({
  tenant: a.tenantID,
  actor: idempotencyActor(a),
  op,
  key,
});
