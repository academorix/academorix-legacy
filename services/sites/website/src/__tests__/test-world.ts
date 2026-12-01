import { withGlobal } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { config } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, idem } from "#lib/testing";
import { getOrm } from "../database/orm";
import { LOCATION_FROM_SOURCE } from "../modules/providers/functions/provider-locations.function";
import { operatorWithCapabilities } from "../../../../platform/support/src/contracts/testing/test-world";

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

/*
 * The service tests share one database across files, so a test that edits a seeded row puts it back
 * (in a `finally` or `afterAll`), or the seed assertions in migrations.test.ts see its leftovers.
 */

/** Put a seeded status chip back to a status, as if no operator had edited it. */
export async function restoreChip(key: string, status: "live" | "beta_invite" | "coming") {
  await withGlobal(await getOrm(), (em) =>
    em
      .getConnection()
      .execute(
        `UPDATE website_status_chips SET status = ?, notes = '{}', changed_by = NULL, reason = NULL WHERE key = ?`,
        [status, key],
      ),
  );
}

/**
 * Keep seeded status chips exactly as they are now (status, notes, who and why) and give back the function that puts them
 * back. For a chip a migration set with its own reason (the Ads chips of migration 13): `restoreChip` would clear that
 * reason, and migrations.test.ts reads it.
 */
export async function keepChips(keys: readonly string[]): Promise<() => Promise<void>> {
  type Kept = {
    key: string;
    status: string;
    notes: string;
    changed_by: string | null;
    reason: string | null;
  };
  const orm = await getOrm();
  const kept = await withGlobal(orm, (em) =>
    em.getConnection().execute<Kept[]>(
      `SELECT key, status, notes::text AS notes, changed_by::text AS changed_by, reason
           FROM website_status_chips WHERE key = ANY(?::text[])`,
      [`{${keys.map((k) => `"${k}"`).join(",")}}`],
    ),
  );
  return async () => {
    for (const k of kept)
      await withGlobal(orm, (em) =>
        em
          .getConnection()
          .execute(
            `UPDATE website_status_chips SET status = ?, notes = ?::jsonb, changed_by = ?::uuid, reason = ? WHERE key = ?`,
            [k.status, k.notes, k.changed_by, k.reason, k.key],
          ),
      );
  };
}

/** Put the seeded Resend provider row back (the migration 10 location, the migration 5 wording, unedited). */
export async function restoreResendProvider() {
  await withGlobal(await getOrm(), (em) =>
    em
      .getConnection()
      .execute(
        `UPDATE website_providers SET wording = '{"en":"Our email provider: sends Academorix email."}', processing_location = ?, changed_by = NULL WHERE key = 'resend'`,
        [LOCATION_FROM_SOURCE.resend!.location],
      ),
  );
}

/** Every test-only chip and provider key starts with this; seed assertions skip such keys. */
export const TEST_KEY_PREFIX = "zz-test-";
export const isTestKey = (key: string): boolean =>
  key.replace(/^\//, "").startsWith(TEST_KEY_PREFIX);
