import type {
  configKeys as RealConfigKeys,
  queryKeys as RealQueryKeys,
} from "@academorix/api/react";
import { QueryClient } from "@tanstack/react-query";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { emptyStationCache, isSessionQuery } from "../kiosk-cache.function";

// The api package's .tsx cannot be loaded by `node --test`, so the keys are written out here; the
// `satisfies` lines fail typecheck if the real ones change, and kiosk-cache.ts checks the rest.
const queryKeys = { me: ["me"] as const satisfies typeof RealQueryKeys.me };
const tenancyKeys = { snapshot: ["tenancy", "snapshot"] as const };
const configKeys = {
  member: ["config", "member"] as const satisfies typeof RealConfigKeys.member,
  bootstrap: (i: { platform: string; version: string }) =>
    ["config", "bootstrap", i.platform, i.version, null, null] as const,
};

/*
 * ACA-2239 / review N9: opening the station empties the reception board's names, but not the
 * session the console's gate stands on (`me`, the tenancy snapshot, the remote config): losing
 * those made the session report "loading", unmounted the station and signed the member out.
 */

const MEMBER = { user: { id: "usr_front_desk" }, activeTenantId: "ten_oryx" };

function seeded() {
  const client = new QueryClient();
  client.setQueryData(queryKeys.me, MEMBER);
  client.setQueryData(tenancyKeys.snapshot, { tenant: { id: "ten_oryx" } });
  client.setQueryData(configKeys.member, { flags: {} });
  client.setQueryData(configKeys.bootstrap({ platform: "web", version: "1.0.0" }), { v: 1 });
  // What the reception board and the walk-in lookup hold: people's names.
  client.setQueryData(["data", "reception", "board", "br_1"], { arrivals: ["Layla Haddad"] });
  client.setQueryData(["data", "athletes", { search: "lay" }], { items: ["Layla Haddad"] });
  client.setQueryData(["admin", "athletes", {}], { items: [] });
  client.setQueryData(["family"], { guardians: [] });
  return client;
}

describe("emptyStationCache", () => {
  it("keeps the session's reads", () => {
    const client = seeded();
    emptyStationCache(client);
    assert.deepEqual(client.getQueryData(queryKeys.me), MEMBER);
    assert.notEqual(client.getQueryData(tenancyKeys.snapshot), undefined);
    assert.notEqual(client.getQueryData(configKeys.member), undefined);
    assert.notEqual(
      client.getQueryData(configKeys.bootstrap({ platform: "web", version: "1.0.0" })),
      undefined,
    );
  });

  it("removes every other read before the station shows anything", () => {
    const client = seeded();
    emptyStationCache(client);
    const left = client
      .getQueryCache()
      .getAll()
      .map((q) => q.queryKey[0])
      .sort();
    assert.deepEqual(left, ["config", "config", "me", "tenancy"]);
    assert.equal(client.getQueryData(["data", "reception", "board", "br_1"]), undefined);
    assert.equal(client.getQueryData(["data", "athletes", { search: "lay" }]), undefined);
  });

  it("does nothing to an empty cache", () => {
    const client = new QueryClient();
    emptyStationCache(client);
    assert.equal(client.getQueryCache().getAll().length, 0);
  });
});

describe("isSessionQuery", () => {
  it("is true only for the session roots", () => {
    assert.equal(isSessionQuery({ queryKey: queryKeys.me }), true);
    assert.equal(isSessionQuery({ queryKey: tenancyKeys.snapshot }), true);
    assert.equal(isSessionQuery({ queryKey: configKeys.member }), true);
    assert.equal(isSessionQuery({ queryKey: ["data", "reception"] }), false);
    assert.equal(isSessionQuery({ queryKey: [] }), false);
  });
});
