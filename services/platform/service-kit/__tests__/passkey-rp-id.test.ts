import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { configFor, DEV_ENCORE_ENV, STAGING_AWS_ENCORE_ENV } from "../env-config";

// Pure rules: Encore's runtime is not loaded (the rule's imports reach `encore.dev` only for
// error types and the environment name), so these run with plain Vitest, without `encore test`.
vi.mock("encore.dev", () => ({
  appMeta: () => ({ environment: { name: "test", type: "test", cloud: "local" } }),
}));

/*
 * The passkey relying party per environment (ACA-2707). A browser runs a WebAuthn ceremony only
 * when the page's host IS the rp id or ends with "." + the rp id (a registrable suffix match), so
 * each environment's Ops origin must match its rp id or Ops can never use a passkey there.
 *
 * The rule written in services/id/identity/README.md ("Passkeys: one relying party per
 * environment"): a passkey belongs to one environment's database. Staging and production share
 * the rp id academorix.com but keep separate databases, so a passkey enrolled on staging is not
 * usable on production and the other way round (the browser may offer it; the server finds no
 * such credential for the account and the step-up fails). staging-aws (academorix.online) is its
 * own relying party: a passkey from academorix.com is never offered there.
 */

const API = "https://example-academorix.encr.app";

/** The browser's rule: the host equals the rp id or sits under it. */
function rpIdCovers(origin: string, rpId: string): boolean {
  const host = new URL(origin).hostname;
  return host === rpId || host.endsWith(`.${rpId}`);
}

describe("passkey relying party per environment", () => {
  const environments = [
    {
      env: "local",
      config: configFor("local", "http://127.0.0.1:4000"),
      rpId: "localhost",
      ops: "http://localhost:3300",
    },
    {
      env: "staging (Encore Cloud / GCP)",
      config: configFor("staging", API, "staging"),
      rpId: "academorix.com",
      ops: "https://staging.ops.academorix.com",
    },
    {
      env: "staging-aws",
      config: configFor("staging", API, STAGING_AWS_ENCORE_ENV),
      rpId: "academorix.online",
      ops: "https://ops.academorix.online",
    },
    {
      env: "production",
      config: configFor("production", API),
      rpId: "academorix.com",
      ops: "https://ops.academorix.com",
    },
  ] as const;

  for (const e of environments) {
    it(`${e.env}: rp id ${e.rpId}, Ops on ${e.ops}`, () => {
      expect(e.config.passkeyRpId).toBe(e.rpId);
      expect(e.config.opsUrl).toBe(e.ops);
    });

    it(`${e.env}: the Ops origin is a registrable suffix match for the rp id`, () => {
      expect(rpIdCovers(e.config.opsUrl, e.config.passkeyRpId)).toBe(true);
      // The console (and the sign-in host) too: a passkey made there works in Ops.
      expect(rpIdCovers(e.config.consoleUrl, e.config.passkeyRpId)).toBe(true);
      expect(rpIdCovers(e.config.authUrl, e.config.passkeyRpId)).toBe(true);
    });
  }

  it("staging-aws is its own relying party: an academorix.com passkey never covers it", () => {
    const aws = configFor("staging", API, STAGING_AWS_ENCORE_ENV);
    expect(rpIdCovers(aws.opsUrl, "academorix.com")).toBe(false);
    expect(rpIdCovers(configFor("production", API).opsUrl, aws.passkeyRpId)).toBe(false);
  });

  it("staging and production share the rp id but not the database (the README rule)", () => {
    // Same rp id: the browser may offer a staging passkey on production. Only the database tells
    // them apart, which is why the step-up looks a credential up by account AND id (never by id
    // alone) and the page says "No passkey for this address on this device" when none matches.
    expect(configFor("staging", API, "staging").passkeyRpId).toBe(
      configFor("production", API).passkeyRpId,
    );
  });

  it("the workers.dev dev host set cannot run passkeys in Ops (a public suffix; the codes are the way in)", () => {
    const dev = configFor("staging", API, DEV_ENCORE_ENV);
    expect(rpIdCovers(dev.consoleUrl, dev.passkeyRpId)).toBe(true);
    expect(rpIdCovers(dev.opsUrl, dev.passkeyRpId)).toBe(false);
  });
});

/*
 * ACA-2766: the mobile app lists each environment's relying party in its `webcredentials:`
 * entitlement (apps/academorix/mobile/app.config.ts `PASSKEY_RP_BY_API`, chosen by EXPO_PUBLIC_API_URL). That
 * table must name, for every API origin, the same rp id this file pins, or a build's native passkey
 * ceremony is refused by iOS. Read as text: the app config is not importable from services.
 */
describe("the mobile app's webcredentials follow each environment's rp id", () => {
  const source = readFileSync(
    new URL("../../../../apps/academorix/mobile/app.config.ts", import.meta.url),
    "utf8",
  );
  const block = source.slice(
    source.indexOf("export const PASSKEY_RP_BY_API"),
    source.indexOf("};", source.indexOf("export const PASSKEY_RP_BY_API")),
  );
  const table = Object.fromEntries(
    [...block.matchAll(/"(https:\/\/[^"]+)":\s*"([^"]+)"/g)].map((m) => [m[1], m[2]]),
  );

  it("names every deployed environment's API with its rp id, and nothing else", () => {
    const expected = Object.fromEntries(
      [
        configFor("production", API),
        configFor("staging", API, "staging"),
        configFor("staging", API, STAGING_AWS_ENCORE_ENV),
      ].map((c) => [c.apiBaseUrl, c.passkeyRpId]),
    );
    expect(table).toEqual(expected);
  });
});
