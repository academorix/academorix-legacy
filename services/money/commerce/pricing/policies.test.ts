import { DEFAULT_BOOKING_POLICY } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../../lib/testing";
import { makeWorld, type World } from "../test-world";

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
