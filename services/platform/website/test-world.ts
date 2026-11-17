import { randomUUID } from "node:crypto";

import { withGlobal } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { config } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, idem } from "../../lib/testing";
import { getOrm } from "./orm";
import { PROVIDERS, SUBPROCESSOR_FROM_CODE } from "./provider-catalogue";
import { operatorWithCapabilities } from "../support/test-world";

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
 * The service tests share one database and Encore runs the test files in parallel, so a test never
 * edits a seeded row (another file's seed assertion could read it while it is changed). A test that
 * needs to change a status chip creates a chip of its own with a unique key, and deletes it at the
 * end. Provider rows are different: the endpoint only knows the providers in provider-catalogue.ts,
 * so the provider tests register a test-only provider in that file's own module copy (see
 * `withTestProvider`) and its row is deleted at the end.
 */

/** Every test-only chip and provider key starts with this; seed assertions skip such keys. */
export const TEST_KEY_PREFIX = "zz-test-";
export const isTestKey = (key: string): boolean =>
  key.replace(/^\//, "").startsWith(TEST_KEY_PREFIX);

/** Insert a status chip only this test knows (unique key `/zz-test-<tag>-<random>`); returns its key. */
export async function insertTestChip(
  tag: string,
  status: "live" | "beta_invite" | "coming",
  kind: "page" | "topic" = "topic",
): Promise<string> {
  const key = `/${TEST_KEY_PREFIX}${tag}-${randomUUID().slice(0, 8)}`;
  await withGlobal(await getOrm(), (em) =>
    em
      .getConnection()
      .execute(
        `INSERT INTO website_status_chips (key, label, kind, status, notes, changed_by, changed_at, reason) VALUES (?, ?, ?, ?, '{}', NULL, now(), NULL)`,
        [key, `Test chip ${tag}`, kind, status],
      ),
  );
  return key;
}

/** Delete a test-only chip (its history rows stay; they carry the test key). */
export async function deleteTestChip(key: string) {
  await withGlobal(await getOrm(), (em) =>
    em.getConnection().execute(`DELETE FROM website_status_chips WHERE key = ?`, [key]),
  );
}

/**
 * Register a test-only provider in this test file's copy of the catalogue (the module graph is per test
 * file, so no other file sees it) and optionally a code-decided subprocessor lock through the same
 * `SUBPROCESSOR_FROM_CODE` path the real locked providers use. Returns the key and a cleanup that
 * unregisters it and deletes its row.
 */
export function withTestProvider(
  tag: string,
  lock?: { value: boolean; lock: "never" | "from_code"; evidence: string },
) {
  const key = `${TEST_KEY_PREFIX}${tag}-${randomUUID().slice(0, 8)}`;
  (PROVIDERS as ProviderDefLike[]).push({
    key,
    name: `Test provider ${tag}`,
    group: "messaging",
    status: "live",
  });
  if (lock) (SUBPROCESSOR_FROM_CODE as Record<string, NonNullable<typeof lock>>)[key] = lock;
  const cleanup = async () => {
    const list = PROVIDERS as ProviderDefLike[];
    const at = list.findIndex((p) => p.key === key);
    if (at >= 0) list.splice(at, 1);
    delete (SUBPROCESSOR_FROM_CODE as Record<string, unknown>)[key];
    await withGlobal(await getOrm(), (em) =>
      em.getConnection().execute(`DELETE FROM website_providers WHERE key = ?`, [key]),
    );
  };
  return { key, cleanup };
}

type ProviderDefLike = { key: string; name: string; group: string; status?: "live" | "coming" };
