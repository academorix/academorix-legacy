// Academorix file contract:
// Purpose: Shared test setup: operator accounts with capabilities, flag helpers and an outcome helper for the website tests.
// Boundary: what test-world declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { errorCodeOf } from "@academorix/domain";
import { config } from "~encore/clients";

import type { AuthData } from "../../../../../lib/auth-data";
import { authAs, idem } from "../../../../../lib/testing";
import { operatorWithCapabilities } from "../../../../support/test-world";

/*
 * Helpers for the website tests: operators on the roster (with and without `website`, fresh and stale
 * second factor), the refusal of a call as `<encore code>/<stable code>`, and the global flag.
 */

export const REASON = "Website control test";

/** The refusal as `<encore code>/<stable code>`, or "ok". */
export const outcome = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as { code?: string; details?: unknown };
    return `${err.code}/${errorCodeOf(err.details) ?? "-"}`;
  }
};

export interface WebsiteWorld {
  /** `website`, second factor proved just now. */
  a: AuthData;
  /** Another operator with `website` (the second operator). */
  b: AuthData;
  /** `website` but a second factor proved too long ago: step-up needed. */
  stale: AuthData;
  /** On the roster with `support` only: reads, never writes. */
  reader: AuthData;
  /** `roster`: may read the operator trail. */
  roster: AuthData;
}

export async function websiteWorld(): Promise<WebsiteWorld> {
  return {
    a: await operatorWithCapabilities(["website"], { name: "Wanda Website" }),
    b: await operatorWithCapabilities(["website"], { name: "Wes Website" }),
    stale: await operatorWithCapabilities(["website"], { fresh: false, name: "Stella Stale" }),
    reader: await operatorWithCapabilities(["support"], { name: "Rita Reader" }),
    roster: await operatorWithCapabilities(["roster"], { name: "Rosa Roster" }),
  };
}

/** Any operator may set a global flag in tests, like the other service tests do. */
const flagOperator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

export const globalFlag = (key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "global", key, value, reason: REASON },
    { authData: flagOperator },
  );

/** A future-proof ISO time `ms` from now (negative = past). */
export const isoFromNow = (ms: number): string => new Date(Date.now() + ms).toISOString();
