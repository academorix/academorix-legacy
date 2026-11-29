import { fromPublicId, withTenant } from "@academorix/db";
import { DEFAULT_BOOKING_POLICY } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { authAs, grant, idem } from "../../../../../../lib/testing";
import { policyInEffect } from "../../entitlements/services/units";
import { getOrm } from "../../../database/orm";
import { makeWorld, type World } from "../../../__tests__/test-world";

/*
 * Row 15.16 / spec 058 E.8: booking-policy versions snapshot the academy's settings (owner
 * defaults 2026-10-18) plus explicit terms, are append-only, archive once, and stay inside the
 * tenant.
 */

let W: World;
let other: World;
const today = () => new Date().toISOString().slice(0, 10);

beforeAll(async () => {
  W = await makeWorld("plv");
  other = await makeWorld("plv2");
});

describe("booking-policy versions", () => {
  it("publishes the settings defaults with explicit overrides, numbering versions", async () => {
    const v1 = await commerce.publishPolicyVersion(
      { idempotencyKey: idem(), effectiveFrom: today() },
      { authData: W.finance },
    );
    expect(v1.id).toMatch(/^plv_/);
    expect(v1.terms).toEqual(DEFAULT_BOOKING_POLICY);

    const v2 = await commerce.publishPolicyVersion(
      { idempotencyKey: idem(), effectiveFrom: today(), terms: { cancelWindowHours: 12 } },
      { authData: W.finance },
    );
    expect(v2.version).toBe(v1.version + 1);
    expect(v2.terms).toEqual({ ...DEFAULT_BOOKING_POLICY, cancelWindowHours: 12 });

    const { versions, settings } = await commerce.listPolicyVersions({ authData: W.finance });
    expect(versions.map((v) => v.id)).toEqual(expect.arrayContaining([v1.id, v2.id]));
    expect(settings).toEqual(DEFAULT_BOOKING_POLICY);
  });

  it("replays the same Idempotency-Key without a second version", async () => {
    const key = idem();
    const req = { idempotencyKey: key, effectiveFrom: today() };
    const a = await commerce.publishPolicyVersion(req, { authData: W.finance });
    const b = await commerce.publishPolicyVersion(req, { authData: W.finance });
    expect(b.id).toBe(a.id);
  });

  it("refuses invalid terms, a past date and callers without pricing.manage", async () => {
    await expect(
      commerce.publishPolicyVersion(
        { idempotencyKey: idem(), effectiveFrom: today(), terms: { holdMinutes: 0 } },
        { authData: W.finance },
      ),
    ).rejects.toThrow(/holdMinutes/);
    await expect(
      commerce.publishPolicyVersion(
        { idempotencyKey: idem(), effectiveFrom: "2000-01-01" },
        { authData: W.finance },
      ),
    ).rejects.toThrow(/past/);
    await expect(
      commerce.publishPolicyVersion(
        { idempotencyKey: idem(), effectiveFrom: today() },
        { authData: W.family },
      ),
    ).rejects.toThrow();
  });

  it("archives once and keeps other tenants out", async () => {
    const v = await commerce.publishPolicyVersion(
      { idempotencyKey: idem(), effectiveFrom: today() },
      { authData: W.finance },
    );
    await expect(
      commerce.archivePolicyVersion(
        { idempotencyKey: idem(), id: v.id },
        { authData: other.finance },
      ),
    ).rejects.toThrow(/not found/);
    const archived = await commerce.archivePolicyVersion(
      { idempotencyKey: idem(), id: v.id },
      { authData: W.finance },
    );
    expect(archived.archivedAt).not.toBeNull();
    const again = await commerce.archivePolicyVersion(
      { idempotencyKey: idem(), id: v.id },
      { authData: W.finance },
    );
    expect(again.archivedAt).toBe(archived.archivedAt);
    const { versions } = await commerce.listPolicyVersions({ authData: other.finance });
    expect(versions.map((x) => x.id)).not.toContain(v.id);
  });
});

describe("programme booking-policy versions", () => {
  const inEffect = async (w: World, path: string | null) =>
    withTenant(await getOrm(), w.owner, (em) => policyInEffect(em, today(), path));

  it("publishes a programme version inside the caller's grant and keeps the academy line apart", async () => {
    const w = await makeWorld("plvp");
    const branchFinance = authAs({
      tenantID: w.tenantId,
      grants: [grant("finance", w.dubai.path)],
      name: "Bushra Branch Finance",
    });
    const academy = await commerce.publishPolicyVersion(
      { idempotencyKey: idem(), effectiveFrom: today(), terms: { cancelWindowHours: 24 } },
      { authData: w.finance },
    );
    expect(academy.academyWide).toBe(true);
    expect(academy.scopePath).toBe(w.rootPath);

    const dubai = await commerce.publishPolicyVersion(
      {
        idempotencyKey: idem(),
        effectiveFrom: today(),
        terms: { cancelWindowHours: 6 },
        scopePath: w.dubai.path,
      },
      { authData: branchFinance },
    );
    expect(dubai.academyWide).toBe(false);
    expect(dubai.scopePath).toBe(w.dubai.path);
    // Numbered on its own line: the programme's first version.
    expect(dubai.version).toBe(1);

    // A branch grant cannot publish (or archive) the academy-wide line.
    await expect(
      commerce.publishPolicyVersion(
        { idempotencyKey: idem(), effectiveFrom: today() },
        { authData: branchFinance },
      ),
    ).rejects.toThrow();
    await expect(
      commerce.archivePolicyVersion(
        { idempotencyKey: idem(), id: academy.id },
        { authData: branchFinance },
      ),
    ).rejects.toThrow();

    // Outside the caller's grant, outside the academy, or not a path: refused.
    await expect(
      commerce.publishPolicyVersion(
        { idempotencyKey: idem(), effectiveFrom: today(), scopePath: w.riyadh.path },
        { authData: branchFinance },
      ),
    ).rejects.toThrow(/outside your academy/);
    await expect(
      commerce.publishPolicyVersion(
        { idempotencyKey: idem(), effectiveFrom: today(), scopePath: "elsewhere.branch" },
        { authData: w.finance },
      ),
    ).rejects.toThrow(/outside your academy/);
    await expect(
      commerce.publishPolicyVersion(
        { idempotencyKey: idem(), effectiveFrom: today(), scopePath: "not a path;" },
        { authData: w.finance },
      ),
    ).rejects.toThrow(/not a scope path/);

    // A Dubai session takes the programme version; a Riyadh one, and no path, the academy line.
    // policyInEffect hands back the row uuid a booking locks (policy_version_id), not the wire id.
    expect((await inEffect(w, w.dubai.path))?.id).toBe(fromPublicId("policyVersion", dubai.id));
    expect((await inEffect(w, w.dubai.path))?.policy.cancelWindowHours).toBe(6);
    expect((await inEffect(w, w.riyadh.path))?.policy.cancelWindowHours).toBe(24);
    expect((await inEffect(w, null))?.policy.cancelWindowHours).toBe(24);

    // Only a grant that holds the programme lists and archives its version.
    const riyadhFinance = authAs({
      tenantID: w.tenantId,
      grants: [grant("finance", w.riyadh.path)],
      name: "Rania Riyadh Finance",
    });
    const riyadhList = (await commerce.listPolicyVersions({ authData: riyadhFinance })).versions;
    expect(riyadhList.map((x) => x.id)).toContain(academy.id);
    expect(riyadhList.map((x) => x.id)).not.toContain(dubai.id);
    const ownerList = (await commerce.listPolicyVersions({ authData: w.finance })).versions;
    expect(ownerList.map((x) => x.id)).toEqual(expect.arrayContaining([academy.id, dubai.id]));
    await expect(
      commerce.archivePolicyVersion(
        { idempotencyKey: idem(), id: dubai.id },
        { authData: riyadhFinance },
      ),
    ).rejects.toThrow(/not found/);
    const archived = await commerce.archivePolicyVersion(
      { idempotencyKey: idem(), id: dubai.id },
      { authData: branchFinance },
    );
    expect(archived.archivedAt).not.toBeNull();
    // Archived: Dubai falls back to the academy line.
    expect((await inEffect(w, w.dubai.path))?.policy.cancelWindowHours).toBe(24);
  });
});
