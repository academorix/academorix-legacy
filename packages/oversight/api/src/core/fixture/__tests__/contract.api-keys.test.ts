import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../index";
import { isApiError, OVERSIGHT_METHOD_DOMAINS, OVERSIGHT_WRITES } from "../../../index";

/*
 * API KEYS (apps/academorix/docs/src/internal/specs/oversight-api.md, SETTINGS): created with a secret that is answered once,
 * listed without it, revoked, rotated, expired by the clock, and the map exchange's links use them.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;
const DAY = 86_400_000;

const key = (() => {
  let n = 0;
  return () => `api-keys-test-${(n += 1)}`;
})();

const T0 = Date.parse("2026-11-16T09:00:00Z");

function make(authorityId: string) {
  let now = T0;
  const api = createFixtureOversightApi({
    latencyMs: 0,
    authorityId,
    clock: () => now,
    idleTimeout: false,
  });
  return {
    api,
    tick: (seconds: number) => void (now += seconds * 1000),
    async signInAs(role: string) {
      const official = (await api.demo!.listDemoOfficials()).find((o) => o.role === role);
      if (!official) throw new Error(`no sample official with role ${role}`);
      await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
    },
    iso: (ms: number) => new Date(ms).toISOString(),
    now: () => now,
  };
}

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
};
const reasonOf = (e: unknown) => (e as { reason?: string }).reason;

describe.each(AUTHORITIES)("API keys (%s)", (authorityId) => {
  it("is in the registry: reads are reads, the rest are writes of the settings domain", () => {
    for (const m of ["listApiKeys", "createApiKey", "revokeApiKey", "rotateApiKey"] as const)
      expect(OVERSIGHT_METHOD_DOMAINS[m]).toBe("settings");
    for (const m of ["createApiKey", "revokeApiKey", "rotateApiKey"] as const)
      expect(OVERSIGHT_WRITES).toContain(m);
    expect(OVERSIGHT_WRITES).not.toContain("listApiKeys");
  });

  it("opens with sample keys that carry no secret, a last-used time and a revoked one", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    const view = await t.api.listApiKeys();
    expect(view.can.manage).toBe(true);
    expect(view.keys.length).toBeGreaterThanOrEqual(3);
    expect(view.keys.map((k) => k.state)).toEqual(expect.arrayContaining(["active", "revoked"]));
    expect(view.keys.some((k) => k.lastUsedAt !== null)).toBe(true);
    for (const k of view.keys) {
      expect(k.prefix).toMatch(/^ak_[0-9a-f]{4}$/);
      expect(Object.keys(k)).not.toContain("secret");
      expect(Object.keys(k)).not.toContain("hash");
    }
    expect(view.limits.overlapDays).toBe(30);
  });

  it("answers the secret once, never in a list, and keeps only a hash", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    const k = key();
    const created = await t.api.createApiKey({
      name: "  Reports   import for the swimming federation ",
      scopes: ["import_reports", "import_reports"],
      expiresAt: t.iso(t.now() + 90 * DAY),
      idempotencyKey: k,
    });
    expect(created.secret).toMatch(/^ak_[0-9a-f]{40}$/);
    expect(created.key).toMatchObject({
      name: "Reports import for the swimming federation",
      scopes: ["import_reports"],
      state: "active",
      lastUsedAt: null,
      revokedAt: null,
    });
    expect(created.key.prefix).toBe(created.secret.slice(0, 7));
    // A replay on the same key answers the first response again, and makes no second key.
    expect(
      await t.api.createApiKey({
        name: "Reports import for the swimming federation",
        scopes: ["import_reports"],
        idempotencyKey: k,
      }),
    ).toEqual(created);
    const listed = await t.api.listApiKeys();
    expect(listed.keys.filter((x) => x.id === created.key.id)).toHaveLength(1);
    expect(JSON.stringify(listed)).not.toContain(created.secret);
    expect(JSON.stringify(await t.api.getGisRules())).not.toContain(created.secret);
    expect(JSON.stringify(await t.api.getSession())).not.toContain(created.secret);
  });

  it("refuses a bad name, no scope, an unknown scope, a past or too distant end and a person in the name", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    const base = { name: "Map exchange", scopes: ["map_exchange" as const] };
    const field = async (over: object) => {
      const e = await failure(() =>
        t.api.createApiKey({ ...base, ...over, idempotencyKey: key() } as never),
      );
      expect(isApiError(e, "invalid_argument")).toBe(true);
      return (e as { details: { field: string }[] }).details.map((d) => d.field);
    };
    expect(await field({ name: "ab" })).toContain("name");
    expect(await field({ scopes: [] })).toContain("scopes");
    expect(await field({ scopes: ["everything"] })).toContain("scopes");
    expect(await field({ expiresAt: t.iso(t.now() - DAY) })).toContain("expiresAt");
    expect(await field({ expiresAt: t.iso(t.now() + 400 * DAY) })).toContain("expiresAt");
    expect(await field({ expiresAt: "tomorrow" })).toContain("expiresAt");
    const person = await failure(() =>
      t.api.createApiKey({
        ...base,
        name: "For ATH-•••• 7731 and his phone 0501234567",
        idempotencyKey: key(),
      }),
    );
    expect(reasonOf(person)).toBe("person_in_text");
  });

  it("records a refusal of text that names a person in the audit log, never the text", async () => {
    const t = make(authorityId);
    await t.signInAs("chairman");
    const before = (await t.api.listAuditEntries({ kind: "refused" })).total;
    await t.signInAs("head_of_licensing");
    await failure(() =>
      t.api.createApiKey({
        name: "For ATH-•••• 7731 and his phone 0501234567",
        scopes: ["map_exchange" as const],
        idempotencyKey: key(),
      }),
    );
    await t.signInAs("chairman");
    const after = await t.api.listAuditEntries({ kind: "refused", limit: 5 });
    expect(after.total).toBe(before + 1);
    expect(after.items[0]!.what.key).toBe("refused_person_in_text");
    expect(JSON.stringify(after.items[0])).not.toContain("7731");
    expect(JSON.stringify(after.items[0])).not.toContain("0501234567");
  });

  it("revokes for good, once, and says who and when", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    const { key: made } = await t.api.createApiKey({
      name: "Vendor key",
      scopes: ["import_reports"],
      idempotencyKey: key(),
    });
    t.tick(60);
    const revoked = await t.api.revokeApiKey({ id: made.id, idempotencyKey: key() });
    expect(revoked).toMatchObject({ state: "revoked" });
    expect(revoked.revokedBy).not.toBeNull();
    expect(revoked.revokedAt).toBe(t.iso(t.now()));
    t.tick(60);
    // Revoking a revoked key answers it unchanged.
    expect((await t.api.revokeApiKey({ id: made.id, idempotencyKey: key() })).revokedAt).toBe(
      revoked.revokedAt,
    );
    expect(
      isApiError(
        await failure(() => t.api.revokeApiKey({ id: "key_999", idempotencyKey: key() })),
        "not_found",
      ),
    ).toBe(true);
    const e = await failure(() => t.api.rotateApiKey({ id: made.id, idempotencyKey: key() }));
    expect(reasonOf(e)).toBe("key_not_active");
  });

  it("rotates: a new key with the same name and scopes, the old one runs for the overlap then expires", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    const old = await t.api.createApiKey({
      name: "GIS desk",
      scopes: ["map_exchange"],
      idempotencyKey: key(),
    });
    const rotated = await t.api.rotateApiKey({ id: old.key.id, idempotencyKey: key() });
    expect(rotated.key).toMatchObject({
      name: "GIS desk",
      scopes: ["map_exchange"],
      state: "active",
      rotatedFrom: old.key.id,
    });
    expect(rotated.secret).not.toBe(old.secret);
    const afterRotation = (await t.api.listApiKeys()).keys.find((k) => k.id === old.key.id)!;
    expect(afterRotation.state).toBe("active");
    expect(Date.parse(afterRotation.expiresAt!)).toBe(t.now() + 30 * DAY);
    // Inside the overlap both keys work.
    const demo = t.api.demo!;
    expect(
      await demo.simulateApiKeyRequest({
        secret: old.secret,
        scope: "map_exchange",
        idempotencyKey: key(),
      }),
    ).toEqual({ outcome: "accepted" });
    t.tick(31 * 86_400);
    // A month on, the demo's session is over: sign in again.
    await t.signInAs("head_of_licensing");
    expect(
      await demo.simulateApiKeyRequest({
        secret: old.secret,
        scope: "map_exchange",
        idempotencyKey: key(),
      }),
    ).toEqual({ outcome: "key_expired" });
    expect(
      await demo.simulateApiKeyRequest({
        secret: rotated.secret,
        scope: "map_exchange",
        idempotencyKey: key(),
      }),
    ).toEqual({ outcome: "accepted" });
    expect((await t.api.listApiKeys()).keys.find((k) => k.id === old.key.id)!.state).toBe(
      "expired",
    );
  });

  it("moves 'last used' only when a request uses the key, and refuses a revoked, an unknown or a wrong-scope key", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    const demo = t.api.demo!;
    const made = await t.api.createApiKey({
      name: "Import",
      scopes: ["import_reports"],
      idempotencyKey: key(),
    });
    expect(
      (await t.api.listApiKeys()).keys.find((k) => k.id === made.key.id)!.lastUsedAt,
    ).toBeNull();
    expect(
      await demo.simulateApiKeyRequest({
        secret: made.secret,
        scope: "map_exchange",
        idempotencyKey: key(),
      }),
    ).toEqual({ outcome: "wrong_scope" });
    t.tick(5);
    expect(
      await demo.simulateApiKeyRequest({
        secret: made.secret,
        scope: "import_reports",
        idempotencyKey: key(),
      }),
    ).toEqual({ outcome: "accepted" });
    expect((await t.api.listApiKeys()).keys.find((k) => k.id === made.key.id)!.lastUsedAt).toBe(
      t.iso(t.now()),
    );
    await t.api.revokeApiKey({ id: made.key.id, idempotencyKey: key() });
    expect(
      await demo.simulateApiKeyRequest({
        secret: made.secret,
        scope: "import_reports",
        idempotencyKey: key(),
      }),
    ).toEqual({ outcome: "key_revoked" });
    expect(
      await demo.simulateApiKeyRequest({
        secret: "ak_unknown",
        scope: "import_reports",
        idempotencyKey: key(),
      }),
    ).toEqual({ outcome: "unknown_key" });
  });

  it("limits the active keys", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    const view = await t.api.listApiKeys();
    const active = view.keys.filter((k) => k.state === "active").length;
    for (let n = active; n < view.limits.maxActive; n += 1)
      await t.api.createApiKey({
        name: `Key ${n}`,
        scopes: ["map_exchange"],
        idempotencyKey: key(),
      });
    const e = await failure(() =>
      t.api.createApiKey({ name: "One too many", scopes: ["map_exchange"], idempotencyKey: key() }),
    );
    expect(reasonOf(e)).toBe("too_many_keys");
  });

  it("is for those who manage settings, and shows in the audit log without a secret", async () => {
    const t = make(authorityId);
    await t.signInAs("analyst");
    for (const run of [
      () => t.api.listApiKeys(),
      () => t.api.createApiKey({ name: "Nope", scopes: ["map_exchange"], idempotencyKey: key() }),
    ])
      expect(isApiError(await failure(run))).toBe(true);
    const a = make(authorityId);
    await a.signInAs("head_of_licensing");
    const made = await a.api.createApiKey({
      name: "Audited",
      scopes: ["map_exchange"],
      idempotencyKey: key(),
    });
    await a.api.revokeApiKey({ id: made.key.id, idempotencyKey: key() });
    await a.signInAs("auditor");
    const audit = await a.api.listAuditEntries({ limit: 5 });
    expect(audit.items.map((i) => i.what.key)).toEqual(
      expect.arrayContaining(["created_api_key", "revoked_api_key"]),
    );
    expect(JSON.stringify(audit)).not.toContain(made.secret);
  });

  it("gives the map exchange links a created key instead of a placeholder, and says when it is gone", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    const rules = await t.api.getGisRules();
    expect(rules.exchange.links.length).toBeGreaterThan(0);
    for (const link of rules.exchange.links) {
      expect(link.url).not.toMatch(/key=|SAMPLE|token|secret/i);
      expect(link.keyState).toBe("active");
    }
    const mine = await t.api.createApiKey({
      name: "Newer GIS key",
      scopes: ["map_exchange"],
      idempotencyKey: key(),
    });
    const next = await t.api.getGisRules();
    expect(next.exchange.links[0]!.keyId).toBe(mine.key.id);
    await t.api.revokeApiKey({ id: mine.key.id, idempotencyKey: key() });
    // The newest active map key is the link's key: the older sample key takes over.
    const again = await t.api.getGisRules();
    expect(again.exchange.links[0]!.keyId).not.toBe(mine.key.id);
    for (const k of (await t.api.listApiKeys()).keys.filter((x) =>
      x.scopes.includes("map_exchange"),
    ))
      if (k.state === "active") await t.api.revokeApiKey({ id: k.id, idempotencyKey: key() });
    const none = await t.api.getGisRules();
    expect(none.exchange.links[0]!.keyState).toBe("revoked");
  });

  it("writes no secret into any file of the package", () => {
    const files = [
      "core/fixture/api-keys.ts",
      "contracts/api-keys.ts",
      "core/fixture/__tests__/contract.api-keys.test.ts",
    ];
    for (const f of files) {
      const text = readFileSync(new URL(`../../../${f}`, import.meta.url), "utf8");
      expect(text, f).not.toMatch(/ak_[0-9a-f]{40}/);
    }
  });
});
