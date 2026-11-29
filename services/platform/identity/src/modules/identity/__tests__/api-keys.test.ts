import { randomBytes } from "node:crypto";

import { beforeAll, describe, expect, it, vi } from "vitest";
import { iam, identity, medical, messaging, safety, support, tenancy } from "~encore/clients";

import { can } from "../../../../../../lib/authz";
import { auditRecorded } from "../../../../../audit/src/infra/topics";
import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { resolveAuth } from "../services/auth";
import { getAuth } from "../services/better-auth";
import { getOrm } from "../../../database/orm";

/*
 * Academy API keys (Settings → Integrations & API, BL 3.1): shown once, hashed at rest, the
 * authHandler resolves them to the creator inside the key's academy, read keys refuse writes,
 * revocation is immediate, keys never reach identity's own endpoints, and another academy
 * sees none of them (RLS).
 */

const password = randomBytes(18).toString("base64url");
const FULL = { athletes: "full", users_access: "full", settings: "full" } as const;
const READ = { athletes: "read", users_access: "read" } as const;

async function provision(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug: testSlug(label),
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  return { ...t, owner: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }) };
}

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

describe("identity: academy API keys", () => {
  let A: Awaited<ReturnType<typeof provision>>;
  let B: Awaited<ReturnType<typeof provision>>;
  let admin: Awaited<ReturnType<typeof resolveAuth>>;
  let user: { userId: string };

  beforeAll(async () => {
    A = await provision("ka");
    B = await provision("kb");
    const email = `${testSlug("k")}@example.test`;
    user = await identity.createUser({
      email,
      name: "Omar Nasser",
      password,
      givenName: "Omar",
      familyName: "Nasser",
    });
    await identity.addMembership({ userId: user.userId, tenantId: A.tenantId, personas: [] });
    await iam.createGrant(
      { idempotencyKey: idem(), subjectUserId: user.userId, role: "admin", scopeId: A.rootScopeId },
      { authData: A.owner },
    );
    const { token } = await getAuth().api.signInEmail({ body: { email, password } });
    const signedIn = await resolveAuth({ authorization: `Bearer ${token}` });
    await identity.switchTenant(
      { idempotencyKey: idem(), tenantId: A.tenantId },
      { authData: signedIn },
    );
    admin = await resolveAuth({ authorization: `Bearer ${token}` });
  });

  it("creates a key whose secret is shown once and resolves to its creator in its academy", async () => {
    expect(admin.tenantID).toBe(A.tenantId);
    const key = idem();
    const made = await identity.createApiKey(
      { idempotencyKey: key, name: "Website sync", permissions: FULL },
      { authData: admin },
    );
    expect(made.secret).toMatch(/^amx_[A-Za-z0-9_-]{43}$/);
    expect(made.key).toMatchObject({ name: "Website sync", access: "write", revokedAt: null });
    expect(made.secret.startsWith(made.key.prefix)).toBe(true);
    // A replay never shows the secret again.
    expect(
      await code(
        identity.createApiKey(
          { idempotencyKey: key, name: "Website sync", permissions: FULL },
          { authData: admin },
        ),
      ),
    ).toBe("already_exists");

    const a = await resolveAuth({ authorization: `Bearer ${made.secret}` });
    expect(a).toMatchObject({
      method: "api_key",
      userID: user.userId,
      tenantID: A.tenantId,
      sessionID: null,
      operator: false,
      apiKeyAccess: "write",
    });
    expect(a.grantedPaths).toEqual([A.rootPath]);

    const list = await identity.listApiKeys({ authData: admin });
    expect(list.canManage).toBe(true);
    const row = list.keys.find((k) => k.id === made.key.id)!;
    expect(row.lastUsedAt).not.toBeNull();
    expect(JSON.stringify(list)).not.toContain(made.secret);

    // Keys never reach identity's own endpoints (no key minting keys).
    expect(await code(identity.listApiKeys({ authData: a }))).toBe("permission_denied");
  });

  it("a read key refuses writes on other services; revoking stops it at once", async () => {
    const made = await identity.createApiKey(
      { idempotencyKey: idem(), name: "Reporting", permissions: READ },
      { authData: admin },
    );
    const a = await resolveAuth({ authorization: `Bearer ${made.secret}` });
    expect(a.apiKeyAccess).toBe("read");
    expect(
      await code(
        iam.createGrant(
          {
            idempotencyKey: idem(),
            subjectUserId: user.userId,
            role: "coach",
            scopeId: A.rootScopeId,
          },
          { authData: a },
        ),
      ),
    ).toBe("permission_denied");

    const revoked = await identity.revokeApiKey(
      { keyId: made.key.id, idempotencyKey: idem() },
      { authData: admin },
    );
    expect(revoked.revokedAt).not.toBeNull();
    await expect(resolveAuth({ authorization: `Bearer ${made.secret}` })).rejects.toMatchObject({
      code: "unauthenticated",
    });
    // A second revoke is a no-op.
    const again = await identity.revokeApiKey(
      { keyId: made.key.id, idempotencyKey: idem() },
      { authData: admin },
    );
    expect(again.revokedAt).toBe(revoked.revokedAt);
  });

  it("rotating gives a new secret with the same scope, revokes the old one and shows it once", async () => {
    const made = await identity.createApiKey(
      { idempotencyKey: idem(), name: "Rotating", permissions: READ },
      { authData: admin },
    );
    const key = idem();
    const rotated = await identity.rotateApiKey(
      { keyId: made.key.id, idempotencyKey: key },
      { authData: admin },
    );
    expect(rotated.secret).toMatch(/^amx_[A-Za-z0-9_-]{43}$/);
    expect(rotated.secret).not.toBe(made.secret);
    expect(rotated.key.id).not.toBe(made.key.id);
    expect(rotated.key).toMatchObject({
      name: "Rotating",
      access: "read",
      scopePath: made.key.scopePath,
      permissions: made.key.permissions,
      expiresAt: made.key.expiresAt,
      revokedAt: null,
    });
    expect(rotated.revoked.revokedAt).not.toBeNull();
    // The old secret stops at once; the new one resolves to the same creator.
    await expect(resolveAuth({ authorization: `Bearer ${made.secret}` })).rejects.toMatchObject({
      code: "unauthenticated",
    });
    const a = await resolveAuth({ authorization: `Bearer ${rotated.secret}` });
    expect(a).toMatchObject({ method: "api_key", userID: user.userId, apiKeyAccess: "read" });
    // A replay never shows the secret again; a revoked key is not rotated.
    expect(
      await code(
        identity.rotateApiKey({ keyId: rotated.key.id, idempotencyKey: key }, { authData: admin }),
      ),
    ).toBe("already_exists");
    expect(
      await code(
        identity.rotateApiKey({ keyId: made.key.id, idempotencyKey: idem() }, { authData: admin }),
      ),
    ).toBe("failed_precondition");
    // The list never carries a secret; a key from another academy is not found.
    expect(JSON.stringify(await identity.listApiKeys({ authData: admin }))).not.toContain(
      rotated.secret,
    );
    expect(
      await code(
        identity.rotateApiKey(
          { keyId: rotated.key.id, idempotencyKey: idem() },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
  });

  it("only the creator can rotate a key: another manager is refused", async () => {
    const made = await identity.createApiKey(
      { idempotencyKey: idem(), name: "Admin key", permissions: READ },
      { authData: admin },
    );
    expect(
      await code(
        identity.rotateApiKey(
          { keyId: made.key.id, idempotencyKey: idem() },
          { authData: A.owner },
        ),
      ),
    ).toBe("permission_denied");
    // The key still works: the refused rotation changed nothing.
    const a = await resolveAuth({ authorization: `Bearer ${made.secret}` });
    expect(a.userID).toBe(admin.userID);
  });

  it("a member who cannot manage settings is refused rotate, and the key keeps working", async () => {
    const made = await identity.createApiKey(
      { idempotencyKey: idem(), name: "Guarded key", permissions: READ },
      { authData: admin },
    );
    const coach = authAs({ tenantID: A.tenantId, grants: [grant("coach", A.rootPath)] });
    expect(
      await code(
        identity.rotateApiKey({ keyId: made.key.id, idempotencyKey: idem() }, { authData: coach }),
      ),
    ).toBe("permission_denied");
    const a = await resolveAuth({ authorization: `Bearer ${made.secret}` });
    expect(a.userID).toBe(admin.userID);
  });

  it("an admin below the academy root manages no keys: canManage false, no keys, create refused", async () => {
    // mayManage asks settings.tenant.edit on the academy root (no swallowed refusal), so an admin
    // who holds it only on a branch is told no and refused the write.
    const branchAdmin = authAs({
      tenantID: A.tenantId,
      grants: [grant("admin", `${A.rootPath}.branch_k`)],
    });
    const list = await identity.listApiKeys({ authData: branchAdmin });
    expect(list.canManage).toBe(false);
    expect(list.keys).toEqual([]);
    expect(
      await code(
        identity.createApiKey(
          { idempotencyKey: idem(), name: "Branch key", permissions: READ },
          { authData: branchAdmin },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("keys never grant support access or read special-category services", async () => {
    const made = await identity.createApiKey(
      { idempotencyKey: idem(), name: "Full access", permissions: FULL },
      { authData: admin },
    );
    const a = await resolveAuth({ authorization: `Bearer ${made.secret}` });
    // Granting support access is a person's consent act: even a write key is refused.
    expect(
      await code(
        support.createGrant(
          {
            idempotencyKey: idem(),
            scope: "academy",
            hours: 1,
            reason: "Integration asked support for help",
            special: true,
          },
          { authData: a },
        ),
      ),
    ).toBe("permission_denied");
    expect(await code(support.listGrants({ authData: a }))).toBe("permission_denied");
    // Medical, safeguarding and messages need a human session.
    expect(await code(medical.medicalRoster({}, { authData: a }))).toBe("permission_denied");
    expect(await code(safety.safeguardingCases({ authData: a }))).toBe("permission_denied");
    expect(await code(messaging.messageInbox({}, { authData: a }))).toBe("permission_denied");
  });

  it("another academy sees none of A's keys; a role without settings.tenant.edit can't manage", async () => {
    const made = await identity.createApiKey(
      { idempotencyKey: idem(), name: "Isolation", permissions: READ },
      { authData: admin },
    );
    const inB = await identity.listApiKeys({ authData: B.owner });
    expect(inB.keys.find((k) => k.id === made.key.id)).toBeUndefined();
    expect(
      await code(
        identity.revokeApiKey(
          { keyId: made.key.id, idempotencyKey: idem() },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    const coach = authAs({ tenantID: A.tenantId, grants: [grant("coach", A.rootPath)] });
    expect(
      await code(
        identity.createApiKey(
          { idempotencyKey: idem(), name: "Nope", permissions: READ },
          { authData: coach },
        ),
      ),
    ).toBe("permission_denied");
    expect((await identity.listApiKeys({ authData: coach })).keys).toEqual([]);
    // RLS fail-closed: no tenant and no hash set → zero rows.
    const bare = await (
      await getOrm()
    ).em
      .fork()
      .getConnection()
      .execute("SELECT count(*)::int AS n FROM api_keys");
    expect(bare[0]?.n).toBe(0);
  });

  it("a scoped key holds only its groups and levels, never more than its creator (20.30)", async () => {
    const made = await identity.createApiKey(
      { idempotencyKey: idem(), name: "Roster export", permissions: { athletes: "read" } },
      { authData: admin },
    );
    expect(made.key).toMatchObject({
      access: "read",
      scopePath: null,
      permissions: { athletes: "read" },
      expiresAt: null,
    });
    const a = await resolveAuth({ authorization: `Bearer ${made.secret}` });
    expect(a.grants.every((g) => g.role === null && g.permission !== null)).toBe(true);
    expect(can(a, "athletes.view", A.rootPath)).toBe(true);
    expect(can(a, "athletes.edit", A.rootPath)).toBe(false);
    expect(can(a, "iam.grants.view", A.rootPath)).toBe(false);

    // A scope outside the creator's grants, an unknown group, a past expiry: refused.
    const cases: {
      scopePath?: string;
      permissions: Record<string, "full" | "read">;
      expiresAt?: string;
    }[] = [
      { scopePath: B.rootPath, permissions: READ },
      { permissions: { nope: "read" as const } },
      { permissions: READ, expiresAt: "2020-01-01T00:00:00Z" },
      { permissions: {} },
    ];
    for (const bad of cases)
      expect(
        await code(
          identity.createApiKey(
            { idempotencyKey: idem(), name: "Bad", ...bad },
            { authData: admin },
          ),
        ),
      ).toBe("invalid_argument");

    // The level cap itself is unit-tested in @academorix/iam (api-keys.test.ts).
    const expiring = await identity.createApiKey(
      {
        idempotencyKey: idem(),
        name: "Season sync",
        permissions: FULL,
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      },
      { authData: admin },
    );
    expect(expiring.key.expiresAt).not.toBeNull();
  });

  it("unknown or malformed keys are unauthenticated", async () => {
    await expect(
      resolveAuth({ authorization: `Bearer amx_${randomBytes(32).toString("base64url")}` }),
    ).rejects.toMatchObject({ code: "unauthenticated" });
    await expect(resolveAuth({ authorization: "Bearer amx_" })).rejects.toMatchObject({
      code: "unauthenticated",
    });
  });

  it("retries of create and rotate re-publish audit entries under stable dedupe keys", async () => {
    const spy = vi.spyOn(auditRecorded, "publish");
    try {
      const key = idem();
      await identity.createApiKey(
        { idempotencyKey: key, name: "Retry sync", permissions: READ },
        { authData: admin },
      );
      await code(
        identity.createApiKey(
          { idempotencyKey: key, name: "Retry sync", permissions: READ },
          { authData: admin },
        ),
      );
      const created = spy.mock.calls.map((c) => c[0]).filter((m) => m.idempotencyKey === key);
      expect(created.length).toBeGreaterThanOrEqual(1);
      expect(new Set(created.map((m) => m.dedupeKey))).toEqual(new Set([`api_key.created:${key}`]));

      const made = await identity.createApiKey(
        { idempotencyKey: idem(), name: "Retry rotate", permissions: READ },
        { authData: admin },
      );
      const rk = idem();
      await identity.rotateApiKey({ keyId: made.key.id, idempotencyKey: rk }, { authData: admin });
      await code(
        identity.rotateApiKey({ keyId: made.key.id, idempotencyKey: rk }, { authData: admin }),
      );
      const rotated = spy.mock.calls
        .map((c) => c[0])
        .filter((m) => m.idempotencyKey?.startsWith(`${rk}:`));
      expect(new Set(rotated.map((m) => m.dedupeKey))).toEqual(
        new Set([`api_key.rotated:${rk}:revoked`, `api_key.rotated:${rk}:created`]),
      );
    } finally {
      spy.mockRestore();
    }
  });
});
