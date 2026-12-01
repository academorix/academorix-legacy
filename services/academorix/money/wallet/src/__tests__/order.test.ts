import { newPublicId, withTenant } from "@academorix/db";
import { ERROR_CODE_FIELD } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { iam, accounts as identity, tenancy, wallet } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { auditRecorded } from "../../../../../platform/audit/src/infra/topics";
import { hashToken, newPassToken } from "../modules/wallet/functions/domain.function";
import { WalletPassRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";

/*
 * The order of the revoke write (`PUT /wallet/passes/:id/revoke`) and the list read, pinned through
 * what a caller and the audit topic can see:
 *
 *   session (tenant)  ->  input check (the pass id)  ->  the row rule (the holder, or an owner /
 *                     admin; in front of the key, C-37 / ACA-830)  ->  Idempotency-Key checks and
 *                     replay lookup  ->  one transaction  ->  audit (only when something changed)
 *                     ->  answer
 *
 * The wallet has no permission key: the rule is membership of the academy plus a rule on the row.
 * So there is no "permission before the key" case here; the tenant check, the id check and the
 * row rule come before the key, a replay runs nothing (no second audit line, the pass is not touched again), a
 * refusal is not remembered, and a no-op audits nothing. Any change to how these endpoints are
 * built, by hand or by the service generator, must keep every case here green without editing it.
 * (`issuePass` is written by hand and not covered here: it needs the people service; its
 * not_found case is in isolation.test.ts.)
 */

interface Stable {
  code: string;
  message: string;
  /** The stable catalogue code carried in `details` ("wallet_pass_not_found", ...), if any. */
  stable: string | undefined;
}

const failure = async (p: Promise<unknown>): Promise<Stable | "ok"> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as {
      code?: string;
      message?: string;
      details?: { fields?: { field: string; message: string }[] };
    };
    return {
      code: err.code ?? String(e),
      message: err.message ?? "",
      stable: err.details?.fields?.find((f) => f.field === ERROR_CODE_FIELD)?.message,
    };
  }
};

// The header is optional on the wire; the typed client wants it, so a missing key is cast.
const noKey = "";

const NOT_FOUND: Stable = {
  code: "not_found",
  message: "wallet pass not found",
  stable: "wallet_pass_not_found",
};

interface World {
  tenantId: string;
  rootPath: string;
  /** The academy's root scope node (for a branch under it). */
  rootScopeId: string;
  /** The root ltree label the seeded passes carry (the audit scope). */
  root: string;
  holder: AuthData;
  other: AuthData;
  owner: AuthData;
  admin: AuthData;
  /** Passes, seeded straight into the table (issuing needs a guardian link in people). */
  seed: (holder: AuthData, opts?: { revoked?: boolean; at?: Date }) => Promise<string>;
  /** The pass's status in the table, read as the academy. */
  status: (id: string) => Promise<string | undefined>;
  /** Put a pass back to active, as if it had been changed behind the endpoint's back. */
  reactivate: (id: string) => Promise<void>;
}

// One tenant per case, so a list or an audit count never carries another case's rows.
async function world(): Promise<World> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "order group",
    slug: testSlug("wor"),
    name: "order academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const member = (role: string, name: string) =>
    authAs({ tenantID: t.tenantId, grants: [grant(role, t.rootPath)], name });
  const holder = member("guardian", "holder");
  const root = holder.grantedPaths[0]!.split(".")[0]!;
  return {
    tenantId: t.tenantId,
    rootPath: t.rootPath,
    rootScopeId: t.rootScopeId,
    root,
    holder,
    other: member("guardian", "other"),
    owner: member("owner", "owner"),
    admin: member("admin", "admin"),
    seed: async (who, opts = {}) => {
      const id = newPublicId("walletPass");
      await withTenant(await getOrm(), holder, async (em) => {
        em.create(WalletPassRow, {
          id: id as never,
          tenantId: t.tenantId as never,
          kind: "membership",
          subjectId: newPublicId("athlete") as never,
          holderUserId: who.userID as never,
          tokenHash: hashToken(newPassToken()),
          status: opts.revoked ? "revoked" : "active",
          rootPath: root,
          createdAt: opts.at ?? new Date(),
          revokedAt: opts.revoked ? new Date() : null,
          revokedBy: opts.revoked ? (who.userID as never) : null,
        });
        await em.flush();
      });
      return id;
    },
    status: async (id) =>
      withTenant(
        await getOrm(),
        holder,
        async (em) => (await em.findOne(WalletPassRow, { id: id as never }))?.status as string,
      ),
    reactivate: async (id) =>
      withTenant(await getOrm(), holder, async (em) => {
        const r = await em.findOneOrFail(WalletPassRow, { id: id as never });
        r.status = "active";
        r.revokedAt = null;
        r.revokedBy = null;
        await em.flush();
      }),
  };
}

describe("order of the wallet revoke write and list read", () => {
  const audits = vi.spyOn(auditRecorded, "publish");

  // Block bodies on purpose: vitest runs a function RETURNED by a hook as its teardown, and the
  // spy (which mockClear() returns) forwards to the real Topic.publish with no `this`.
  beforeAll(() => {
    audits.mockClear();
  });
  afterAll(() => {
    audits.mockRestore();
  });

  /** The wallet audit lines this tenant published, oldest first. */
  const lines = (tenantId: string, action?: string) =>
    audits.mock.calls
      .map(([m]) => m)
      .filter(
        (m) =>
          m.tenantId === tenantId &&
          m.action.startsWith("wallet_pass.") &&
          (!action || m.action === action),
      );

  it("O1 the tenant, then the pass id, then the row rule, are checked before the key", async () => {
    const w = await world();
    const pass = await w.seed(w.holder);

    // No academy entered: the tenant error wins over a malformed id, on a write and on a read.
    const noTenant = authAs({ tenantID: null, name: "nowhere" });
    const noTenantError = {
      code: "failed_precondition",
      message: "no active tenant; switch tenant first",
      stable: "no_active_tenant",
    };
    expect(
      await failure(
        wallet.revokePass({ id: "not-an-id", idempotencyKey: noKey }, { authData: noTenant }),
      ),
    ).toEqual(noTenantError);
    expect(await failure(wallet.listPasses({ authData: noTenant }))).toEqual(noTenantError);

    // A malformed id with no key, and with a bad key: the id error, never the key message.
    const badId = {
      code: "invalid_argument",
      message: "not a wallet pass id",
      stable: "wallet_pass_id_invalid",
    };
    for (const key of [noKey, "short"])
      expect(
        await failure(
          wallet.revokePass({ id: "not-an-id", idempotencyKey: key }, { authData: w.holder }),
        ),
      ).toEqual(badId);
    // An id of another kind is malformed too.
    expect(
      await failure(
        wallet.revokePass(
          { id: newPublicId("athlete"), idempotencyKey: noKey },
          { authData: w.holder },
        ),
      ),
    ).toEqual(badId);

    // A well-formed id: the row rule, then the key (C-37). The holder's own pass: no key, then a
    // key of the wrong shape. An unknown id is not_found whatever the key.
    expect(
      await failure(wallet.revokePass({ id: pass, idempotencyKey: noKey }, { authData: w.holder })),
    ).toEqual({
      code: "invalid_argument",
      message: "Idempotency-Key header is required",
      stable: "idempotency_key_required",
    });
    expect(
      await failure(
        wallet.revokePass({ id: pass, idempotencyKey: "short" }, { authData: w.holder }),
      ),
    ).toEqual({
      code: "invalid_argument",
      message: "Idempotency-Key must be 8–128 characters [A-Za-z0-9_.:-]",
      stable: "idempotency_key_invalid",
    });
    for (const key of [noKey, "short"])
      expect(
        await failure(
          wallet.revokePass(
            { id: newPublicId("walletPass"), idempotencyKey: key },
            { authData: w.holder },
          ),
        ),
      ).toEqual(NOT_FOUND);

    expect(await w.status(pass)).toBe("active");
    expect(lines(w.tenantId)).toHaveLength(0);
  });

  it("O2 a replay returns the first answer and runs nothing", async () => {
    const w = await world();
    const pass = await w.seed(w.holder);
    const key = idem();
    const first = await wallet.revokePass(
      { id: pass, idempotencyKey: key },
      { authData: w.holder },
    );
    expect(first).toMatchObject({ id: pass, status: "revoked" });
    expect(await w.status(pass)).toBe("revoked");

    // The pass is put back behind the endpoint's back: a replay still answers the first body, does
    // not touch the row and does not audit again.
    await w.reactivate(pass);
    const again = await wallet.revokePass(
      { id: pass, idempotencyKey: key },
      { authData: w.holder },
    );
    expect(again).toEqual(first);
    expect(await w.status(pass)).toBe("active");

    const revoked = lines(w.tenantId, "wallet_pass.revoked");
    expect(revoked).toHaveLength(1);
    expect(revoked[0]).toMatchObject({ idempotencyKey: key });
    expect(lines(w.tenantId)).toHaveLength(1);
  });

  it("O3 the row rule runs in front of the replay: a refusal stores nothing and audits nothing", async () => {
    const w = await world();
    const pass = await w.seed(w.holder);
    const key = idem();

    // Another guardian of the academy is not the holder: not_found, the same answer as for an
    // unknown pass (no existence leak), on a first call and again with the same key.
    for (let i = 0; i < 2; i++)
      expect(
        await failure(wallet.revokePass({ id: pass, idempotencyKey: key }, { authData: w.other })),
      ).toEqual(NOT_FOUND);
    expect(
      await failure(
        wallet.revokePass(
          { id: newPublicId("walletPass"), idempotencyKey: key },
          { authData: w.other },
        ),
      ),
    ).toEqual(NOT_FOUND);
    expect(await w.status(pass)).toBe("active");
    expect(lines(w.tenantId)).toHaveLength(0);

    // The refusal was not remembered, and the key is per caller: the holder with the same key
    // runs the write (neither a stored refusal nor another member's stored answer is served).
    const done = await wallet.revokePass({ id: pass, idempotencyKey: key }, { authData: w.holder });
    expect(done.status).toBe("revoked");
    expect(lines(w.tenantId, "wallet_pass.revoked")).toHaveLength(1);

    // Another member sending the key of a stored answer is still refused, not served that body.
    expect(
      await failure(wallet.revokePass({ id: pass, idempotencyKey: key }, { authData: w.other })),
    ).toEqual(NOT_FOUND);
    expect(lines(w.tenantId)).toHaveLength(1);
  });

  it("O4 one audit line on a change, none on a no-op or a replay", async () => {
    const w = await world();
    const pass = await w.seed(w.holder);
    const k1 = idem();
    const once = await wallet.revokePass({ id: pass, idempotencyKey: k1 }, { authData: w.holder });
    expect(once).toMatchObject({ id: pass, status: "revoked" });
    expect(once.revokedAt).not.toBeNull();

    const revoked = lines(w.tenantId, "wallet_pass.revoked");
    expect(revoked).toHaveLength(1);
    expect(revoked[0]).toMatchObject({
      action: "wallet_pass.revoked",
      tenantId: w.tenantId,
      scopePath: w.root,
      idempotencyKey: k1,
      target: { type: "wallet_pass", id: pass },
      changes: [{ field: "status", before: "active", after: "revoked", class: "public" }],
    });

    // Revoking an already revoked pass with a new key changes nothing: same answer, no new line.
    const twice = await wallet.revokePass(
      { id: pass, idempotencyKey: idem() },
      { authData: w.holder },
    );
    expect(twice).toEqual(once);
    // A replay of the first key answers the first body and still adds nothing.
    const replay = await wallet.revokePass(
      { id: pass, idempotencyKey: k1 },
      { authData: w.holder },
    );
    expect(replay).toEqual(once);
    expect(lines(w.tenantId)).toHaveLength(1);
  });

  it("O5 the holder, or an owner / admin, may revoke: a row rule, not a permission key", async () => {
    const w = await world();

    // A plain guardian revokes their own pass (no permission key is needed) ...
    const own = await w.seed(w.holder);
    expect(
      (await wallet.revokePass({ id: own, idempotencyKey: idem() }, { authData: w.holder })).status,
    ).toBe("revoked");

    // ... and not another member's.
    const theirs = await w.seed(w.holder);
    expect(
      await failure(
        wallet.revokePass({ id: theirs, idempotencyKey: idem() }, { authData: w.other }),
      ),
    ).toEqual(NOT_FOUND);
    expect(await w.status(theirs)).toBe("active");

    // An owner and an admin may revoke a pass they do not hold; the line names the pass's scope.
    const byOwner = await wallet.revokePass(
      { id: theirs, idempotencyKey: idem() },
      { authData: w.owner },
    );
    expect(byOwner.status).toBe("revoked");
    const another = await w.seed(w.holder);
    const byAdmin = await wallet.revokePass(
      { id: another, idempotencyKey: idem() },
      { authData: w.admin },
    );
    expect(byAdmin.status).toBe("revoked");

    const revoked = lines(w.tenantId, "wallet_pass.revoked");
    expect(revoked.map((m) => m.target.id)).toEqual([own, theirs, another]);
    expect(revoked.every((m) => m.scopePath === w.root)).toBe(true);
    expect(revoked.map((m) => m.actor.name)).toEqual(["holder", "owner", "admin"]);
  });

  it("O7 someone else's pass needs a permission scoped to them: a branch-only owner / admin is refused (CTO 28 Nov)", async () => {
    const w = await world();
    const branch = (role: string) =>
      authAs({
        tenantID: w.tenantId,
        grants: [grant(role, `${w.rootPath}.branch_one`)],
        name: role,
      });
    const staffPass = async (holder: AuthData): Promise<string> => {
      const id = newPublicId("walletPass");
      await withTenant(await getOrm(), w.holder, async (em) => {
        em.create(WalletPassRow, {
          id,
          tenantId: w.tenantId,
          kind: "staff_id",
          subjectId: null,
          holderUserId: holder.userID,
          tokenHash: hashToken(newPassToken()),
          status: "active",
          rootPath: w.root,
          createdAt: new Date(),
          revokedAt: null,
          revokedBy: null,
        });
        await em.flush();
      });
      return id;
    };
    const coach = authAs({
      tenantID: w.tenantId,
      grants: [grant("coach", w.rootPath)],
      name: "coach",
    });
    // A membership pass (the athlete's node is the root here) and a staff ID (no staff grant in
    // iam: asked at the root): a branch-only owner or admin reads not_found, nothing changes.
    const membership = await w.seed(w.holder);
    const staff = await staffPass(coach);
    for (const who of [branch("owner"), branch("admin")])
      for (const id of [membership, staff])
        expect(
          await failure(wallet.revokePass({ id, idempotencyKey: idem() }, { authData: who })),
        ).toEqual(NOT_FOUND);
    expect(await w.status(membership)).toBe("active");
    expect(await w.status(staff)).toBe("active");
    // The academy's admin at the root revokes both; the staff member revokes their own ID.
    for (const id of [membership, staff])
      expect(
        (await wallet.revokePass({ id, idempotencyKey: idem() }, { authData: w.admin })).status,
      ).toBe("revoked");
    const own = await staffPass(coach);
    expect(
      (await wallet.revokePass({ id: own, idempotencyKey: idem() }, { authData: coach })).status,
    ).toBe("revoked");
  });

  it("O8 a custom role counts as staff: a root custom role plus a branch coach grant is asked at the root (CTO 28 Nov)", async () => {
    const w = await world();
    const branch = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "branch", parentId: w.rootScopeId, name: "Branch one" },
      { authData: w.owner },
    );
    // A real member in iam: a custom role at the root (iam expands it into role-less grants) and
    // a coach grant on the branch.
    const userId = newPublicId("user");
    await identity.addMembership({
      userId,
      tenantId: w.tenantId,
      personas: [],
      requireVerified: false,
    });
    const role = await iam.createCustomRole(
      { idempotencyKey: idem(), name: `Kit managers ${idem()}`, groups: { users_access: "read" } },
      { authData: w.owner },
    );
    for (const g of [
      { role: `custom:${role.id}`, scopeId: w.rootScopeId },
      { role: "coach", scopeId: branch.id },
    ])
      await iam.createGrant(
        { idempotencyKey: idem(), subjectUserId: userId, ...g },
        { authData: w.owner },
      );
    const id = newPublicId("walletPass");
    await withTenant(await getOrm(), w.holder, async (em) => {
      em.create(WalletPassRow, {
        id,
        tenantId: w.tenantId,
        kind: "staff_id",
        subjectId: null,
        holderUserId: userId,
        tokenHash: hashToken(newPassToken()),
        status: "active",
        rootPath: w.root,
        createdAt: new Date(),
        revokedAt: null,
        revokedBy: null,
      });
      await em.flush();
    });
    // The branch's admin holds iam.grants.manage on the branch only, not at the root where the
    // custom role sits: not_found, the pass stays active.
    const branchAdmin = authAs({
      tenantID: w.tenantId,
      grants: [grant("admin", branch.path)],
      name: "branch admin",
    });
    expect(
      await failure(wallet.revokePass({ id, idempotencyKey: idem() }, { authData: branchAdmin })),
    ).toEqual(NOT_FOUND);
    expect(await w.status(id)).toBe("active");
    expect(
      (await wallet.revokePass({ id, idempotencyKey: idem() }, { authData: w.admin })).status,
    ).toBe("revoked");
  });

  it("O6 the list holds only the caller's own passes, newest first, with no token", async () => {
    const w = await world();
    const old = await w.seed(w.holder, { revoked: true, at: new Date("2026-01-01T00:00:00Z") });
    const fresh = await w.seed(w.holder, { at: new Date("2026-06-01T00:00:00Z") });
    const mine = await w.seed(w.other);

    const list = await wallet.listPasses({ authData: w.holder });
    expect(list.items.map((p) => p.id)).toEqual([fresh, old]);
    expect(list.items.map((p) => p.status)).toEqual(["active", "revoked"]);
    for (const p of list.items)
      expect(Object.keys(p).sort()).toEqual([
        "createdAt",
        "id",
        "kind",
        "revokedAt",
        "status",
        "subjectId",
      ]);
    expect((await wallet.listPasses({ authData: w.other })).items.map((p) => p.id)).toEqual([mine]);
    // An owner's list is their own passes too: the rows of other members are not in it.
    expect((await wallet.listPasses({ authData: w.owner })).items).toHaveLength(0);
    expect(lines(w.tenantId)).toHaveLength(0);
  });
});
